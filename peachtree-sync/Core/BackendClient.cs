using System;
using System.Collections.Generic;
using System.Linq;
using System.Net.Http;
using System.Text;
using System.Threading.Tasks;

namespace PeachtreeSync.Core
{
    public class PendingResult
    {
        public DateTime GeneratedAt { get; set; }
        public List<string> Warnings { get; set; } = new List<string>();
        public List<SyncRecord> Records { get; set; } = new List<SyncRecord>();
    }

    public class HistoryRow
    {
        public string EntityType { get; set; }
        public string LocalId { get; set; }
        public string PeachtreeId { get; set; }
        public string Status { get; set; }
        public string Method { get; set; }
        public decimal? Amount { get; set; }
        public int Attempts { get; set; }
        public string LastError { get; set; }
        public string FileName { get; set; }
        public DateTime? SyncedAt { get; set; }
        public DateTime? UpdatedAt { get; set; }
    }

    /// <summary>Talks to the stock system backend (routes/peachtree.route.js).</summary>
    public class BackendClient : IDisposable
    {
        private readonly HttpClient _http;

        public BackendClient(AppSettings settings)
        {
            if (string.IsNullOrWhiteSpace(settings.BackendUrl))
                throw new InvalidOperationException("Set the backend URL in Settings.");
            if (string.IsNullOrWhiteSpace(settings.IntegrationKey))
                throw new InvalidOperationException("Set the integration key in Settings.");
            _http = new HttpClient
            {
                BaseAddress = new Uri(settings.BackendUrl.TrimEnd('/') + "/"),
                Timeout = TimeSpan.FromSeconds(120),
            };
            _http.DefaultRequestHeaders.Add("X-Integration-Key", settings.IntegrationKey.Trim());
        }

        public async Task<PendingResult> GetPendingAsync(DateTime since, int limit)
        {
            var data = await GetDataAsync(
                $"api/integration/peachtree/pending?since={since:yyyy-MM-dd}&limit={limit}");
            var result = new PendingResult
            {
                GeneratedAt = Json.Date(data, "generatedAt") ?? DateTime.Now,
                Warnings = Json.List(data, "warnings").Select(w => w?.ToString()).ToList(),
            };
            foreach (var r in Json.List(data, "records"))
                result.Records.Add(SyncRecord.FromJson(r));
            return result;
        }

        public async Task SaveResultsAsync(IList<SyncResult> results)
        {
            // Small chunks keep each request well under the server's body limit
            for (int i = 0; i < results.Count; i += 200)
            {
                var chunk = results.Skip(i).Take(200).Select(r => r.ToJson()).ToList();
                await PostDataAsync("api/integration/peachtree/results",
                    new Dictionary<string, object> { ["results"] = chunk });
            }
        }

        public async Task<int> ResetAsync(IEnumerable<(string entityType, string localId)> records)
        {
            var list = records.Select(r => new Dictionary<string, object>
            {
                ["entityType"] = r.entityType,
                ["localId"] = r.localId,
            }).ToList();
            if (list.Count == 0) return 0;
            var data = await PostDataAsync("api/integration/peachtree/reset",
                new Dictionary<string, object> { ["records"] = list });
            return Json.Int(data, "reset");
        }

        public async Task<(int total, List<HistoryRow> rows)> GetHistoryAsync(
            string entityType, string status, string search, int page, int limit)
        {
            var q = new StringBuilder($"api/integration/peachtree/history?page={page}&limit={limit}");
            if (!string.IsNullOrEmpty(entityType)) q.Append("&entityType=").Append(Uri.EscapeDataString(entityType));
            if (!string.IsNullOrEmpty(status)) q.Append("&status=").Append(Uri.EscapeDataString(status));
            if (!string.IsNullOrEmpty(search)) q.Append("&search=").Append(Uri.EscapeDataString(search));
            var data = await GetDataAsync(q.ToString());
            var rows = Json.List(data, "rows").Select(r => new HistoryRow
            {
                EntityType = Json.Str(r, "entityType"),
                LocalId = Json.Str(r, "localId"),
                PeachtreeId = Json.Str(r, "peachtreeId"),
                Status = Json.Str(r, "status"),
                Method = Json.Str(r, "method"),
                Amount = Json.Dec(r, "amount"),
                Attempts = Json.Int(r, "attempts"),
                LastError = Json.Str(r, "lastError"),
                FileName = Json.Str(r, "fileName"),
                SyncedAt = Json.Date(r, "syncedAt"),
                UpdatedAt = Json.Date(r, "updatedAt"),
            }).ToList();
            return (Json.Int(data, "total"), rows);
        }

        private async Task<object> GetDataAsync(string path)
        {
            using (var res = await _http.GetAsync(path))
                return await ReadDataAsync(res);
        }

        private async Task<object> PostDataAsync(string path, object body)
        {
            using (var content = new StringContent(Json.Stringify(body), Encoding.UTF8, "application/json"))
            using (var res = await _http.PostAsync(path, content))
                return await ReadDataAsync(res);
        }

        private static async Task<object> ReadDataAsync(HttpResponseMessage res)
        {
            var text = await res.Content.ReadAsStringAsync();
            object parsed = null;
            try { parsed = Json.Parse(text); } catch { /* not JSON */ }
            if (!res.IsSuccessStatusCode || parsed == null || !Json.Bool(parsed, "success"))
            {
                var message = Json.Str(parsed, "message") ?? Json.Str(Json.Dict(parsed, "error"), "message");
                if (string.IsNullOrEmpty(message))
                    message = text.Length > 300 ? text.Substring(0, 300) : text;
                throw new InvalidOperationException(
                    $"Backend answered {(int)res.StatusCode} {res.ReasonPhrase}: {message}");
            }
            return Json.Dict(parsed, "data") ?? (object)new Dictionary<string, object>();
        }

        public void Dispose() => _http.Dispose();
    }
}
