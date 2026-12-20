using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using PeachtreeSync.Writers;

namespace PeachtreeSync.Core
{
    public class RunSummary
    {
        public int Sent;
        public int Exported;
        public int Failed;
        public int Skipped;
        public string ExportFolder;
        public List<string> Files = new List<string>();
        public List<string> Messages = new List<string>();

        public int Total => Sent + Exported + Failed;

        public override string ToString()
        {
            var parts = new List<string>();
            if (Sent > 0) parts.Add($"{Sent} written to Peachtree");
            if (Exported > 0) parts.Add($"{Exported} put in import files");
            if (Failed > 0) parts.Add($"{Failed} failed");
            if (Skipped > 0) parts.Add($"{Skipped} left for later");
            return parts.Count == 0 ? "Nothing to send" : string.Join(", ", parts);
        }
    }

    /// <summary>
    /// One sync run: decide what to send, write it to Peachtree (import files
    /// or direct), and store the outcome in the backend.
    /// </summary>
    public class SyncEngine
    {
        private readonly AppSettings _s;

        public SyncEngine(AppSettings settings)
        {
            _s = settings.Clone();
        }

        public async Task<PendingResult> LoadPendingAsync()
        {
            using (var api = new BackendClient(_s))
            {
                var pending = await api.GetPendingAsync(_s.StartDate, _s.BatchLimit);
                foreach (var w in pending.Warnings) Log.Warn("Backend: " + w);
                return pending;
            }
        }

        /// <summary>
        /// Send records. Automatic runs leave out record types that are switched
        /// off, records that failed too often, and changed master data that the
        /// CSV import cannot update.
        /// </summary>
        /// <param name="allPending">Everything waiting (to bring along the customers, vendors and items the records use).</param>
        public async Task<RunSummary> SendAsync(IList<SyncRecord> records, bool automatic, bool dryRun = false,
            IList<SyncRecord> allPending = null)
        {
            var summary = new RunSummary();
            var toSend = new List<SyncRecord>();
            foreach (var r in records.OrderBy(r => EntityTypes.Rank(r.EntityType)).ThenBy(r => r.Date))
            {
                if (automatic)
                {
                    if (!_s.IsTypeEnabled(r.EntityType)) { summary.Skipped++; continue; }
                    if (r.LastStatus == SyncResult.Failed && r.Attempts >= _s.MaxAutoAttempts) { summary.Skipped++; continue; }
                    if (r.IsChanged && _s.MasterDataMethod == WriteMethod.CsvImportFiles) { summary.Skipped++; continue; }
                }
                toSend.Add(r);
            }
            if (toSend.Count == 0) return summary;

            // Master data a transaction needs, still waiting (never sent, or failed)
            var waitingMaster = (allPending ?? records)
                .Where(r => EntityTypes.IsMasterData(r.EntityType) && !r.IsChanged)
                .GroupBy(r => MasterKey(r.EntityType, r.PeachtreeId))
                .ToDictionary(g => g.Key, g => g.First());
            foreach (var t in toSend.Where(r => !EntityTypes.IsMasterData(r.EntityType)).ToList())
            {
                foreach (var key in Dependencies(t))
                {
                    if (waitingMaster.TryGetValue(key, out var m) && !toSend.Contains(m)) toSend.Add(m);
                }
            }

            var results = new List<SyncResult>();
            var csv = new CsvExportWriter(_s, CsvLayouts.Load());
            var master = toSend.Where(r => EntityTypes.IsMasterData(r.EntityType))
                .OrderBy(r => EntityTypes.Rank(r.EntityType)).ToList();
            var transactions = toSend.Where(r => !EntityTypes.IsMasterData(r.EntityType)).ToList();

            if (master.Count > 0)
            {
                if (_s.MasterDataMethod == WriteMethod.DirectExperimental)
                {
                    try
                    {
                        results.AddRange(new DirectPeachtreeWriter(_s).Write(master));
                    }
                    catch (Exception ex)
                    {
                        // Could not reach Peachtree at all: leave the records waiting
                        Log.Error("Direct mode: " + ex.Message);
                        summary.Messages.Add("Direct mode: " + ex.Message);
                        results.AddRange(master.Select(r => SyncResult.For(r, SyncResult.Failed, "DIRECT", ex.Message)));
                    }
                }
                else
                {
                    results.AddRange(csv.Write(master));
                }
            }
            if (transactions.Count > 0)
            {
                // Hold back transactions whose customer / vendor / item did not make it
                var done = new HashSet<string>(results
                    .Where(r => r.Status == SyncResult.Sent || r.Status == SyncResult.Exported)
                    .Select(r => MasterKey(r.EntityType, r.PeachtreeId)));
                var ready = new List<SyncRecord>();
                foreach (var t in transactions)
                {
                    var missing = Dependencies(t).Where(k => waitingMaster.ContainsKey(k) && !done.Contains(k)).ToList();
                    if (missing.Count == 0) { ready.Add(t); continue; }
                    csv.NotReady.Add((t, "waits for " + string.Join(", ", missing.Select(DescribeKey)) + " to reach Peachtree first"));
                }
                results.AddRange(csv.Write(ready));
            }

            foreach (var r in results)
            {
                if (r.Status == SyncResult.Sent) summary.Sent++;
                else if (r.Status == SyncResult.Exported) summary.Exported++;
                else if (r.Status == SyncResult.Failed)
                {
                    summary.Failed++;
                    Log.Warn($"{EntityTypes.Label(r.EntityType)} {r.PeachtreeId}: {r.Message}");
                }
            }
            if (csv.NotReady.Count > 0)
            {
                summary.Skipped += csv.NotReady.Count;
                foreach (var g in csv.NotReady.GroupBy(n => n.reason))
                {
                    var types = string.Join(", ", g.Select(n => EntityTypes.PluralLabel(n.record.EntityType)).Distinct());
                    var msg = $"{g.Count()} record(s) left waiting ({types}): {g.Key}";
                    Log.Warn(msg);
                    summary.Messages.Add(msg);
                }
            }
            summary.Files.AddRange(csv.FilesWritten);
            if (csv.FilesWritten.Count > 0) summary.ExportFolder = csv.RunFolder;

            if (dryRun)
            {
                Log.Info($"Dry run: {summary}. Results were NOT stored in the backend.");
                return summary;
            }

            using (var api = new BackendClient(_s))
                await api.SaveResultsAsync(results);
            Log.Info((automatic ? "Automatic run: " : "Run: ") + summary +
                     (summary.ExportFolder != null ? $". Import files: {summary.ExportFolder}" : ""));
            return summary;
        }

        private static string MasterKey(string entityType, string peachtreeId) =>
            entityType + ":" + (peachtreeId ?? "").ToUpperInvariant();

        private static string DescribeKey(string key)
        {
            var i = key.IndexOf(':');
            return EntityTypes.Label(key.Substring(0, i)).ToLowerInvariant() + " " + key.Substring(i + 1);
        }

        /// <summary>The customer / vendor / items a transaction uses.</summary>
        private static IEnumerable<string> Dependencies(SyncRecord t)
        {
            var d = t.Data;
            switch (t.EntityType)
            {
                case EntityTypes.Sale:
                case EntityTypes.SaleCredit:
                    yield return MasterKey(EntityTypes.Customer, Json.Str(d, "customerId"));
                    foreach (var l in Json.List(d, "lines")) yield return MasterKey(EntityTypes.Item, Json.Str(l, "itemId"));
                    break;
                case EntityTypes.Purchase:
                    yield return MasterKey(EntityTypes.Vendor, Json.Str(d, "vendorId"));
                    foreach (var l in Json.List(d, "lines")) yield return MasterKey(EntityTypes.Item, Json.Str(l, "itemId"));
                    break;
                case EntityTypes.PurchasePayment:
                    yield return MasterKey(EntityTypes.Vendor, Json.Str(d, "vendorId"));
                    break;
            }
        }

        /// <summary>Record a decision without writing anything to Peachtree.</summary>
        public async Task MarkAsync(IList<SyncRecord> records, string status, string method, string message)
        {
            var results = records.Select(r => SyncResult.For(r, status, method, message)).ToList();
            if (results.Count == 0) return;
            using (var api = new BackendClient(_s))
                await api.SaveResultsAsync(results);
            Log.Info($"Marked {results.Count} record(s) as {status}{(method != null ? " (" + method + ")" : "")}.");
        }

        /// <summary>Forget the sync state so the records are offered again.</summary>
        public async Task<int> ResetAsync(IEnumerable<(string entityType, string localId)> records)
        {
            using (var api = new BackendClient(_s))
            {
                var n = await api.ResetAsync(records);
                Log.Info($"{n} record(s) will be offered again.");
                return n;
            }
        }
    }
}
