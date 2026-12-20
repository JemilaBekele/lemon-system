using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.Web.Script.Serialization;

namespace PeachtreeSync.Core
{
    /// <summary>Small helpers around the built-in JSON serializer.</summary>
    public static class Json
    {
        private static JavaScriptSerializer NewSerializer()
        {
            return new JavaScriptSerializer { MaxJsonLength = int.MaxValue, RecursionLimit = 200 };
        }

        public static object Parse(string text)
        {
            return NewSerializer().DeserializeObject(text);
        }

        public static T Parse<T>(string text)
        {
            return NewSerializer().Deserialize<T>(text);
        }

        public static string Stringify(object value)
        {
            return NewSerializer().Serialize(value);
        }

        /// <summary>Indented JSON, for showing a record to people.</summary>
        public static string Pretty(object value)
        {
            var sb = new System.Text.StringBuilder();
            WritePretty(sb, value, 0);
            return sb.ToString();
        }

        private static void WritePretty(System.Text.StringBuilder sb, object value, int indent)
        {
            string pad = new string(' ', indent * 2);
            string padIn = new string(' ', (indent + 1) * 2);
            if (value is IDictionary<string, object> dict)
            {
                if (dict.Count == 0) { sb.Append("{}"); return; }
                sb.Append("{\n");
                int i = 0;
                foreach (var kv in dict)
                {
                    sb.Append(padIn).Append(Stringify(kv.Key)).Append(": ");
                    WritePretty(sb, kv.Value, indent + 1);
                    if (++i < dict.Count) sb.Append(',');
                    sb.Append('\n');
                }
                sb.Append(pad).Append('}');
            }
            else if (value is IEnumerable list && !(value is string))
            {
                var items = new List<object>();
                foreach (var o in list) items.Add(o);
                if (items.Count == 0) { sb.Append("[]"); return; }
                sb.Append("[\n");
                for (int i = 0; i < items.Count; i++)
                {
                    sb.Append(padIn);
                    WritePretty(sb, items[i], indent + 1);
                    if (i < items.Count - 1) sb.Append(',');
                    sb.Append('\n');
                }
                sb.Append(pad).Append(']');
            }
            else
            {
                sb.Append(Stringify(value));
            }
        }

        // ---- Reading values out of parsed JSON ---------------------------------

        public static IDictionary<string, object> Dict(object o, string key)
        {
            var d = o as IDictionary<string, object>;
            if (d == null || !d.TryGetValue(key, out var v)) return null;
            return v as IDictionary<string, object>;
        }

        public static List<object> List(object o, string key)
        {
            var d = o as IDictionary<string, object>;
            var result = new List<object>();
            if (d == null || !d.TryGetValue(key, out var v) || v == null) return result;
            if (v is IEnumerable e && !(v is string)) foreach (var item in e) result.Add(item);
            return result;
        }

        public static string Str(object o, string key)
        {
            var d = o as IDictionary<string, object>;
            if (d == null || !d.TryGetValue(key, out var v) || v == null) return null;
            if (v is string s) return s;
            if (v is IFormattable f) return f.ToString(null, CultureInfo.InvariantCulture);
            return v.ToString();
        }

        public static decimal? Dec(object o, string key)
        {
            var d = o as IDictionary<string, object>;
            if (d == null || !d.TryGetValue(key, out var v) || v == null) return null;
            try
            {
                if (v is string s)
                    return decimal.Parse(s, NumberStyles.Any, CultureInfo.InvariantCulture);
                return Convert.ToDecimal(v, CultureInfo.InvariantCulture);
            }
            catch { return null; }
        }

        public static int Int(object o, string key)
        {
            var v = Dec(o, key);
            return v.HasValue ? (int)v.Value : 0;
        }

        public static bool Bool(object o, string key)
        {
            var d = o as IDictionary<string, object>;
            if (d == null || !d.TryGetValue(key, out var v) || v == null) return false;
            if (v is bool b) return b;
            return string.Equals(v.ToString(), "true", StringComparison.OrdinalIgnoreCase);
        }

        /// <summary>ISO-8601 date from the backend, as local time.</summary>
        public static DateTime? Date(object o, string key)
        {
            var s = Str(o, key);
            if (string.IsNullOrEmpty(s)) return null;
            if (DateTime.TryParse(s, CultureInfo.InvariantCulture,
                    DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal, out var utc))
                return utc.ToLocalTime();
            return null;
        }
    }
}
