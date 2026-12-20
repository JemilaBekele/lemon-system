// Test copy only: vendor / purchase / payment through Peachtree's library. Post with Post.exe afterwards.
using System; using System.Collections; using System.IO; using System.Linq; using System.Reflection;
class PurPay {
  const string D = @"C:\Program Files (x86)\Sage Software\Peachtree"; static Assembly BL;
  static Type T(string n) { return BL.GetType("Sage.Peachtree.BusinessLogic." + n, false) ?? BL.GetType("Sage.Peachtree.BusinessLogic.Collections." + n, true); }
  const BindingFlags F = BindingFlags.Public | BindingFlags.Static | BindingFlags.Instance;
  static object Get(object o, string p) { return (o as Type ?? o.GetType()).GetProperty(p, F).GetValue(o is Type ? null : o, null); }
  static void Set(object o, string p, object v) { var pi = o.GetType().GetProperty(p); if (pi == null) throw new Exception("no property " + p); var t = Nullable.GetUnderlyingType(pi.PropertyType) ?? pi.PropertyType; pi.SetValue(o, t.IsInstanceOfType(v) ? v : Convert.ChangeType(v, t), null); }
  static object Call(object o, string m, params object[] a) { var mi = (o as Type ?? o.GetType()).GetMethod(m, a.Select(x => x.GetType()).ToArray()); try { return mi.Invoke(o is Type ? null : o, a); } catch (TargetInvocationException x) { throw x.InnerException; } }
  static object Rec(string type, string id) { var o = Activator.CreateInstance(T(type)); Call(o, "Load", id); return o; }
  static uint Acc(string id) { return Convert.ToUInt32(Get(Rec("Account", id), "RecordNumber")); }
  static object Trx(string type, string reference, string name, DateTime date, uint vend, uint gl, decimal main) {
    var x = Activator.CreateInstance(T(type)); Call(x, "LoadDefaults");
    var lk = Get(x, "LedgerKey"); Set(lk, "Date", date); if (Get(lk, "Module").ToString() != "P") throw new Exception("module is " + Get(lk, "Module")); Set(lk, "RecordNumber", vend);
    uint period = (uint)Call(Get(T("GLPeriods"), "Instance"), "GetPeriodForDate", date); if (period == 0) throw new Exception("date outside the open years");
    Set(Get(x, "JournalKey"), "Period", period); Set(x, "TrxIsPosted", 0);
    Set(x, "Reference", reference); Set(x, "Description", name); Set(x, "GLAcntNumber", gl); Set(x, "MainAmount", main); return x;
  }
  static object Line(object x, string type, decimal amount, uint gl, uint row, string desc, uint vend, DateTime date) {
    var d = Activator.CreateInstance(T(type)); Set(d, "Amount", amount); Set(d, "GLAcntNumber", gl); Set(d, "RowNumber", row); Set(d, "RowDescription", desc);
    Set(d, "VendorRecordNumber", vend); Set(d, "RowDate", date); Set(d, "IncludeinGL", true); var l = Get(x, type + "s"); l.GetType().GetMethod("Add", new[] { d.GetType() }).Invoke(l, new[] { d }); return d;
  }
  static void Save(object o) {
    try { o.GetType().GetMethod("Save", Type.EmptyTypes).Invoke(o, null); }
    catch (TargetInvocationException x) { var p = x.InnerException.GetType().GetProperty("ProblemList"); if (p != null) foreach (var q in (IEnumerable)p.GetValue(x.InnerException, null)) Console.WriteLine("PROBLEM " + Get(q, "PropertyName") + ": " + Get(q, "Message")); throw x.InnerException; }
  }
  static object Bill(string reference) { return ((IEnumerable)Activator.CreateInstance(T("PurchaseInvoiceList"))).Cast<object>().Single(x => (Get(x, "Reference") as string) == reference); }
  static int Main(string[] a) {
    string path = Path.GetFullPath(a[1]).TrimEnd('\\'); if (!Path.GetFileName(path).Equals("ptsyncts", StringComparison.OrdinalIgnoreCase)) { Console.WriteLine("REFUSED"); return 2; }
    AppDomain.CurrentDomain.AssemblyResolve += (s, e) => { var p = Path.Combine(D, new AssemblyName(e.Name).Name + ".dll"); return File.Exists(p) ? Assembly.LoadFrom(p) : null; };
    Environment.SetEnvironmentVariable("PATH", D + ";" + Environment.GetEnvironmentVariable("PATH"));
    BL = Assembly.LoadFrom(Path.Combine(D, "Sage.Peachtree.BusinessLogic.dll")); var ses = Get(T("CompanySession"), "Instance");
    if (!(bool)ses.GetType().GetMethod("LoginExternalUser").Invoke(ses, new object[] { Environment.MachineName, a[0], null, null, path })) return 1;
    object flag = null; int rc = 0; var date = new DateTime(2010, 3, 16); const string V = "PTSYNC-VEND", N = "Peachtree Sync vendor";
    try {
      string cmd = a[2]; if (cmd != "show") flag = Call(ses, "FlagCompanyInUse", false);
      if (cmd == "vendor") { var v = Activator.CreateInstance(T("Vendor")); Call(T("Vendor"), "RefreshDefaults"); Call(v, "LoadDefaults"); Set(v, "ID", V); Set(v, "Description", N); Set(v, "GLAccountNumber", Acc("75500-00")); Save(v); Console.WriteLine("vendor saved"); }
      else if (cmd == "purchase") { // purchase REF AMOUNT
        decimal amt = decimal.Parse(a[4]); uint vend = Convert.ToUInt32(Get(Rec("Vendor", V), "RecordNumber")), ap = Acc("20000-00");
        var x = Trx("PurchaseInvoice", a[3], N, date, vend, ap, -amt); Set(x, "DateDue", date.AddDays(30)); Set(x, "LastUsedDistNumber", 1);
        Set(Line(x, "PurchaseInvoiceDetail", -amt, ap, 0, N, vend, date), "InvNumForThisTrx", a[3]);
        var d = Line(x, "PurchaseInvoiceDetail", amt, Acc("75500-00"), 1, "Peachtree Sync purchase line", vend, date); Set(d, "InvNumForThisTrx", a[3]); Set(d, "DistNumber", 1);
        Save(x); Console.WriteLine("purchase saved, post order " + Get(x, "PostOrder")); }
      else if (cmd == "pay") { // pay REF AMOUNT BILLREF
        decimal amt = decimal.Parse(a[4]); var bill = Bill(a[5]); uint vend = Convert.ToUInt32(Get(Get(bill, "LedgerKey"), "RecordNumber")), cash = Acc("10200-00");
        decimal open = -(decimal)Get(bill, "MainAmount") + (decimal)Get(bill, "AmountPaid"); if (amt > open) throw new Exception("payment " + amt + " is more than the open " + open);
        var x = Trx("CashDisbursement", a[3], N, date, vend, cash, -amt); Set(x, "TotalInvoicePaid", amt); Set(x, "Memo", "Payment on " + a[5]);
        Line(x, "CashDisbursementDetail", -amt, cash, 0, N, vend, date);
        var d = Line(x, "CashDisbursementDetail", amt, Convert.ToUInt32(Get(bill, "GLAcntNumber")), 1, "", vend, date); Set(d, "InvNumForThisTrx", a[5]); Set(d, "LinkToAnotherTrx", Get(bill, "PostOrder"));
        Save(x); Console.WriteLine("payment saved, post order " + Get(x, "PostOrder")); }
      else { var s = "";
        foreach (var id in new[] { "10200-00", "20000-00", "75500-00" }) s += id + "=" + Call(Rec("Account", id), "GetPeriodEndingBalance", 17u) + "  "; Console.WriteLine(s);
        try { var v = Rec("Vendor", V); Console.WriteLine("vendor balance=" + Get(v, "Balance") + " lastInvoice=" + Get(v, "LastInvoiceAmount") + " lastPayment=" + Get(v, "LastPaymentAmount")); } catch (Exception) { Console.WriteLine("vendor not there"); }
        foreach (var t in new[] { "PurchaseInvoiceList", "CashDisbursementList" }) foreach (var x in ((IEnumerable)Activator.CreateInstance(T(t))).Cast<object>().Where(x => ((Get(x, "Reference") as string) ?? "").StartsWith("PTSYNC")))
          Console.WriteLine(Get(x, "Reference") + " amount=" + Get(x, "MainAmount") + " posted=" + Get(x, "TrxIsPosted") + (t[0] == 'P' ? " paid=" + Get(x, "AmountPaid") + " completed=" + Get(x, "CompletedDate") : "")); }
    } catch (Exception x) { Console.WriteLine("ERROR " + x); rc = 1; }
    finally { if (flag != null) flag.GetType().GetMethod("End", Type.EmptyTypes).Invoke(flag, null); Call(ses, "LogoutExternalUser"); }
    return rc;
  }
}
