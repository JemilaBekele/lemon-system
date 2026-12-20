using System; using System.Collections; using System.IO; using System.Linq; using System.Reflection;
class Dump {
  const string Dir = @"C:\Program Files (x86)\Sage Software\Peachtree";
  static Assembly BL;
  static Type T(string n) { return BL.GetType("Sage.Peachtree.BusinessLogic." + n, false) ?? BL.GetType("Sage.Peachtree.BusinessLogic.Collections." + n, true); }
  static object Get(object o, string p) { var t = o as Type ?? o.GetType(); return t.GetProperty(p, BindingFlags.Public|BindingFlags.Static|BindingFlags.Instance).GetValue(o is Type ? null : o, null); }
  static void Props(object o, string indent) {
    foreach (var p in o.GetType().GetProperties(BindingFlags.Public|BindingFlags.Instance).OrderBy(p => p.Name)) {
      if (p.GetIndexParameters().Length > 0) continue;
      object v; try { v = p.GetValue(o, null); } catch (Exception ex) { v = "!" + (ex.InnerException ?? ex).GetType().Name; }
      string s = v == null ? "null" : (v is string || v.GetType().IsPrimitive || v is decimal || v is DateTime || v is Guid || v.GetType().IsEnum) ? v.ToString() : "<" + v.GetType().Name + ">";
      if (s == "" || s == "0" || s == "00000000-0000-0000-0000-000000000000" || s == "null" || s == "False") continue;
      Console.WriteLine(indent + p.Name + " = " + s);
      if (Environment.GetEnvironmentVariable("DEEP") != null && v != null && (v.GetType().Name.StartsWith("JournalKey") || v.GetType().Name == "NameAndAddress")) Props(v, indent + "    ");
    }
  }
  [STAThread] static int Main(string[] a) {
    AppDomain.CurrentDomain.AssemblyResolve += (s, e) => { var n = new AssemblyName(e.Name).Name; var p = Path.Combine(Dir, n + ".dll"); return File.Exists(p) ? Assembly.LoadFrom(p) : null; };
    Environment.SetEnvironmentVariable("PATH", Dir + ";" + Environment.GetEnvironmentVariable("PATH"));
    BL = Assembly.LoadFrom(Path.Combine(Dir, "Sage.Peachtree.BusinessLogic.dll"));
    object session = Get(T("CompanySession"), "Instance");
    var login = session.GetType().GetMethod("LoginExternalUser");
    if (!(bool)login.Invoke(session, new object[] { Environment.MachineName, a[0], null, null, a[1] })) { Console.WriteLine("login failed"); return 1; }
    try {
      string what = a[2];
      if (what == "invoices") {
        var list = (IEnumerable)Activator.CreateInstance(T("SalesInvoiceList"));
        int n = 0; object last = null;
        foreach (var inv in list) { n++; last = inv; if (Get(inv, "Reference") as string == (a.Length > 3 ? a[3] : "")) { last = inv; break; } }
        Console.WriteLine("count scanned " + n);
        Console.WriteLine("=== HEADER"); Props(last, "  ");
        int i = 0; foreach (var d in (IEnumerable)Get(last, "SalesInvoiceDetails")) { Console.WriteLine("=== DETAIL " + (i++) + " " + d.GetType().Name); Props(d, "  "); }
      } else if (what == "accounts") {
        foreach (var acc in (IEnumerable)Activator.CreateInstance(T("AccountList"))) Console.WriteLine(Get(acc, "RecordNumber") + "\t" + Get(acc, "ID") + "\t" + Get(acc, "Description") + "\t" + Get(acc, "AccountType"));
      } else if (what == "refs") {
        int n = 0; foreach (var inv in (IEnumerable)Activator.CreateInstance(T("SalesInvoiceList"))) { if (n++ < 2000) Console.WriteLine(Get(inv, "Reference") + "\t" + Get(inv, "PostOrder") + "\t" + Get(inv, "MainAmount") + "\t" + Get(inv, "TrxIsPosted")); }
      } else if (what == "customer") {
        var c = Activator.CreateInstance(T("Customer")); c.GetType().GetMethod("Load", new[] { typeof(string) }).Invoke(c, new object[] { a[3] }); Props(c, "  ");
      } else if (what == "account") {
        foreach (var x in a.Skip(3)) { var c = Activator.CreateInstance(T("Account")); int rn; if (int.TryParse(x, out rn)) c.GetType().GetMethod("Load", new[] { typeof(int) }).Invoke(c, new object[] { rn }); else c.GetType().GetMethod("Load", new[] { typeof(string) }).Invoke(c, new object[] { x }); Console.WriteLine("== " + x); Props(c, "  "); }
      } else if (what == "periods") {
        var co = Get(T("Company"), "Instance"); Console.WriteLine("PostingType=" + Get(co, "PostingType"));
        var gp = Get(T("GLPeriods"), "Instance"); Console.WriteLine("CurrentPeriod=" + Get(gp, "CurrentPeriod") + " YearOfCurrent=" + Get(gp, "YearOfCurrentPeriod") + " CurrentYearPeriodNumber=" + Get(gp, "CurrentYearPeriodNumber"));
        foreach (var x in new[] { "2010-03-15", "2010-04-15", "2026-12-17" }) { var dt = DateTime.Parse(x); try { Console.WriteLine(x + " -> period " + gp.GetType().GetMethod("GetPeriodForDate").Invoke(gp, new object[] { dt })); } catch (Exception ex) { Console.WriteLine(x + " -> " + (ex.InnerException ?? ex).Message); } }
        for (uint p = 15; p <= 19; p++) Console.WriteLine("period " + p + ": " + gp.GetType().GetMethod("GetFromDateForPeriod").Invoke(gp, new object[] { p }) + " .. " + gp.GetType().GetMethod("GetToDateForPeriod").Invoke(gp, new object[] { p }));
      } else if (what == "spstatus") {
        foreach (var x in (IEnumerable)Activator.CreateInstance(T("SmartPostingStatusList"))) { Console.WriteLine("--"); Props(x, "  "); }
      } else if (what == "mysp") {
        var ct = (uint)Get(session, "CompanyFolderCreationTime"); Console.WriteLine("folderCT=" + ct + " exists=" + T("SmartPostingStatus").GetMethod("DoesSmartPostingStatusExist", new[] { typeof(uint) }).Invoke(null, new object[] { ct }));
        var c = Activator.CreateInstance(T("SmartPostingStatus")); c.GetType().GetMethod("Load", new[] { typeof(uint) }).Invoke(c, new object[] { ct }); Props(c, "  ");
      } else if (what == "trx") { /* trx <ListType> <DetailsProp> <reference or #n for last n summary> */
        var all = ((IEnumerable)Activator.CreateInstance(T(a[3]))).Cast<object>().ToList();
        if (a[5].StartsWith("#")) { foreach (var x in all.OrderByDescending(x => Convert.ToInt32(Get(x, "PostOrder"))).Take(int.Parse(a[5].Substring(1)))) Console.WriteLine(Get(x, "Reference") + "\t" + Get(x, "PostOrder") + "\t" + Get(x, "MainAmount") + "\t" + Get(x, "TrxIsPosted") + "\t" + Get(x, "Description")); }
        else foreach (var x in all.Where(x => (Get(x, "Reference") as string) == a[5] || Get(x, "PostOrder").ToString() == a[5])) { Console.WriteLine("=== HEADER"); Props(x, "  "); int i = 0; foreach (var d in (IEnumerable)Get(x, a[4])) { Console.WriteLine("=== DETAIL " + (i++)); Props(d, "  "); } }
      } else if (what == "vendor") {
        var c = Activator.CreateInstance(T("Vendor")); c.GetType().GetMethod("Load", new[] { typeof(string) }).Invoke(c, new object[] { a[3] }); Props(c, "  ");
      } else if (what == "items") {
        foreach (var x in ((IEnumerable)Activator.CreateInstance(T("InventoryItemList"))).Cast<object>()) Console.WriteLine(Get(x, "RecordNumber") + "\t" + Get(x, "ID") + "\t" + Get(x, "Class") + "\t" + Get(x, "Description"));
      } else if (what == "uses") { /* uses <ListType> <itemRecNo,...> */
        var want = a[4].Split(',').ToList(); foreach (var x in ((IEnumerable)Activator.CreateInstance(T(a[3]))).Cast<object>()) { var ds = ((IEnumerable)Get(x, "TransactionDetails")).Cast<object>().ToList(); foreach (var d in ds) if (want.Contains(Get(d, "ItemRecordNumber").ToString())) { Console.WriteLine(Get(x, "PostOrder") + "\t" + Get(x, "Reference") + "\titem " + Get(d, "ItemRecordNumber") + "\tlines " + ds.Count); break; } }
      } else if (what == "item") {
        var c = Activator.CreateInstance(T("InventoryItem")); c.GetType().GetMethod("Load", new[] { typeof(string) }).Invoke(c, new object[] { a[3] }); Props(c, "  ");
      }
    } catch (Exception ex) { Console.WriteLine("ERROR " + ex); }
    finally { session.GetType().GetMethod("LogoutExternalUser").Invoke(session, null); }
    return 0;
  }
}
