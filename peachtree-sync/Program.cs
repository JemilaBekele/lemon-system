using System;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;
using PeachtreeSync.Core;
using PeachtreeSync.UI;
using PeachtreeSync.Writers;

namespace PeachtreeSync
{
    internal static class Program
    {
        [DllImport("kernel32.dll")]
        private static extern bool AttachConsole(int processId);

        /// <summary>
        /// No arguments: the desktop app.
        ///   --run-once [--dry-run] [--all] [--out DIR]
        ///       One sync run without a window (for Windows Task Scheduler or testing).
        ///       --dry-run writes the files but does not store results in the backend.
        ///       --all sends every waiting record, like "Send all waiting" (default: automatic-mode rules).
        ///       Environment: PEACHTREE_SYNC_BACKEND, PEACHTREE_SYNC_KEY override the saved settings.
        ///   --check-library   Load Peachtree's library and list the types the app uses (no login).
        ///   --probe [--company DIR] [--dbn NAME] [--server PC] [--write --confirm-copy]
        ///       Phase 0 check: log in to a company and read a few things.
        ///       --write also saves the test customer PTSYNC-TEST (COPY only).
        /// Exit code: 0 = ok, 1 = some records failed, 2 = error.
        /// </summary>
        [STAThread]
        private static int Main(string[] args)
        {
            if (args.Length == 0)
            {
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Application.ThreadException += (s, e) => Log.Error("Unexpected error: " + e.Exception);
                Application.Run(new MainForm());
                return 0;
            }

            AttachConsole(-1);
            Console.WriteLine();
            Log.Written += (when, level, message) => Console.WriteLine($"{when:HH:mm:ss} {level,-7} {message}");
            try
            {
                if (args.Contains("--check-library"))
                {
                    var s = AppSettings.Load();
                    PeachtreeLibrary.Load(s.PeachtreeProgramFolder).CheckTypes().ForEach(Log.Info);
                    return 0;
                }
                if (args.Contains("--probe"))
                    return Probe(args);
                if (args.Contains("--run-once"))
                    return RunOnceAsync(args).GetAwaiter().GetResult();

                Console.WriteLine("Unknown arguments. Use --run-once [--dry-run] [--all] [--out DIR], --check-library, or --probe [--company DIR] [--dbn NAME] [--write --confirm-copy].");
                return 2;
            }
            catch (Exception ex)
            {
                Log.Error(ex.Message);
                if (args.Contains("--verbose")) Console.WriteLine(ex.ToString());
                return 2;
            }
        }

        /// <summary>
        /// Phase 0 check of the internal library on one company. Read-only,
        /// unless --write --confirm-copy: then it also saves the test customer
        /// PTSYNC-TEST. Only ever use --write on a COPY of a company.
        /// </summary>
        private static int Probe(string[] args)
        {
            var s = AppSettings.Load();
            var company = Arg(args, "--company");
            var dbn = Arg(args, "--dbn");
            var server = Arg(args, "--server");
            if (company != null) { s.CompanyFolder = company; s.DatabaseName = dbn ?? ""; }
            else if (dbn != null) s.DatabaseName = dbn;
            if (server != null) s.PervasiveServer = server;

            bool write = args.Contains("--write");
            if (write && !args.Contains("--confirm-copy"))
            {
                Log.Error("--write saves a test customer. Add --confirm-copy to say the company folder is a COPY.");
                return 2;
            }
            DirectPeachtreeWriter.Probe(s, write).ForEach(Log.Info);
            return 0;
        }

        private static string Arg(string[] args, string name)
        {
            int i = Array.IndexOf(args, name);
            return i >= 0 && i + 1 < args.Length ? args[i + 1] : null;
        }

        private static async Task<int> RunOnceAsync(string[] args)
        {
            var s = AppSettings.Load();
            var backend = Environment.GetEnvironmentVariable("PEACHTREE_SYNC_BACKEND");
            var key = Environment.GetEnvironmentVariable("PEACHTREE_SYNC_KEY");
            if (!string.IsNullOrEmpty(backend)) s.BackendUrl = backend;
            if (!string.IsNullOrEmpty(key)) s.IntegrationKey = key;
            int outIndex = Array.IndexOf(args, "--out");
            if (outIndex >= 0 && outIndex + 1 < args.Length) s.ExportFolder = args[outIndex + 1];
            bool dryRun = args.Contains("--dry-run");
            bool all = args.Contains("--all");

            var engine = new SyncEngine(s);
            var pending = await engine.LoadPendingAsync();
            Log.Info($"{pending.Records.Count} record(s) waiting since {s.StartDate:yyyy-MM-dd}.");
            var summary = await engine.SendAsync(pending.Records, automatic: !all, dryRun: dryRun, allPending: pending.Records);
            Log.Info(summary.ToString());
            foreach (var f in summary.Files) Log.Info("  file: " + f);
            return summary.Failed > 0 ? 1 : 0;
        }
    }
}
