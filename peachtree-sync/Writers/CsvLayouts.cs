using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using PeachtreeSync.Core;

namespace PeachtreeSync.Writers
{
    public class CsvLayout
    {
        public string EntityType { get; set; }
        public string File { get; set; }
        public string PeachtreeImport { get; set; }
        public List<string> Columns { get; set; } = new List<string>();
    }

    /// <summary>The column layouts in layouts.json (next to the .exe).</summary>
    public class CsvLayouts
    {
        public static string FilePath =>
            Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "layouts.json");

        private readonly Dictionary<string, CsvLayout> _byType;
        private readonly object _raw;

        private CsvLayouts(object raw)
        {
            _raw = raw;
            _byType = new Dictionary<string, CsvLayout>(StringComparer.OrdinalIgnoreCase);
            foreach (var l in Json.List(raw, "layouts"))
            {
                var layout = new CsvLayout
                {
                    EntityType = Json.Str(l, "entityType"),
                    File = Json.Str(l, "file"),
                    PeachtreeImport = Json.Str(l, "peachtreeImport"),
                    Columns = Json.List(l, "columns").Select(c => c?.ToString()).ToList(),
                };
                if (!string.IsNullOrEmpty(layout.EntityType)) _byType[layout.EntityType] = layout;
            }
        }

        public static CsvLayouts Load()
        {
            if (!System.IO.File.Exists(FilePath))
                throw new FileNotFoundException("layouts.json is missing next to the program.", FilePath);
            return new CsvLayouts(Json.Parse(System.IO.File.ReadAllText(FilePath)));
        }

        public CsvLayout For(string entityType)
        {
            if (_byType.TryGetValue(entityType, out var l)) return l;
            throw new InvalidOperationException($"layouts.json has no layout for '{entityType}'.");
        }

        public IEnumerable<CsvLayout> All => _byType.Values;

        /// <summary>Replace one layout's columns and save layouts.json.</summary>
        public void SetColumns(string entityType, IList<string> columns)
        {
            For(entityType).Columns = columns.ToList();
            foreach (var l in Json.List(_raw, "layouts"))
            {
                if (l is IDictionary<string, object> d &&
                    string.Equals(Json.Str(d, "entityType"), entityType, StringComparison.OrdinalIgnoreCase))
                    d["columns"] = columns.Cast<object>().ToArray();
            }
            System.IO.File.WriteAllText(FilePath, Json.Pretty(_raw));
        }

        /// <summary>Headings of a CSV file exported from Peachtree (first row).</summary>
        public static List<string> ReadHeadings(string csvPath)
        {
            using (var reader = new StreamReader(csvPath, Encoding.Default))
            {
                var first = reader.ReadLine();
                return first == null ? new List<string>() : CsvFile.ParseLine(first);
            }
        }
    }

    /// <summary>Plain CSV reading and writing, the way Peachtree's import expects it.</summary>
    public static class CsvFile
    {
        // Peachtree 2010 is not Unicode: write Windows-1252
        public static readonly Encoding PeachtreeEncoding = Encoding.GetEncoding(1252,
            new EncoderReplacementFallback("?"), new DecoderReplacementFallback("?"));

        public static string Escape(string value)
        {
            if (value == null) return "";
            value = value.Replace("\r", " ").Replace("\n", " ");
            if (value.IndexOfAny(new[] { ',', '"' }) >= 0 || value.StartsWith(" ") || value.EndsWith(" "))
                return "\"" + value.Replace("\"", "\"\"") + "\"";
            return value;
        }

        public static List<string> ParseLine(string line)
        {
            var result = new List<string>();
            var sb = new StringBuilder();
            bool quoted = false;
            for (int i = 0; i < line.Length; i++)
            {
                char c = line[i];
                if (quoted)
                {
                    if (c == '"' && i + 1 < line.Length && line[i + 1] == '"') { sb.Append('"'); i++; }
                    else if (c == '"') quoted = false;
                    else sb.Append(c);
                }
                else if (c == '"') quoted = true;
                else if (c == ',') { result.Add(sb.ToString()); sb.Clear(); }
                else sb.Append(c);
            }
            result.Add(sb.ToString());
            return result;
        }
    }
}
