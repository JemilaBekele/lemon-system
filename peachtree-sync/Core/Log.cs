using System;
using System.IO;

namespace PeachtreeSync.Core
{
    public enum LogLevel { Info, Warning, Error }

    /// <summary>
    /// App log: shown in the Log tab and written to
    /// %APPDATA%\PeachtreeSync\logs\yyyy-MM-dd.log
    /// </summary>
    public static class Log
    {
        private static readonly object FileLock = new object();

        public static event Action<DateTime, LogLevel, string> Written;

        public static string Folder => Path.Combine(AppSettings.DataFolder, "logs");

        public static void Info(string message) => Write(LogLevel.Info, message);
        public static void Warn(string message) => Write(LogLevel.Warning, message);
        public static void Error(string message) => Write(LogLevel.Error, message);

        public static void Write(LogLevel level, string message)
        {
            var now = DateTime.Now;
            try
            {
                lock (FileLock)
                {
                    Directory.CreateDirectory(Folder);
                    File.AppendAllText(
                        Path.Combine(Folder, now.ToString("yyyy-MM-dd") + ".log"),
                        $"{now:HH:mm:ss} {level.ToString().ToUpperInvariant(),-7} {message}{Environment.NewLine}");
                }
            }
            catch
            {
                // Logging must never stop a sync
            }
            Written?.Invoke(now, level, message);
        }
    }
}
