// Test copy only: item lines on a sales invoice, purchase and credit memo, through Peachtree's library. Post with Post.exe afterwards.
using System; using System.Collections; using System.IO; using System.Linq; using System.Reflection;
class ItemTest {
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
  static readonly DateTime Dt = new DateTime(2010, 3, 17); const string Cust = "PTSYNC-TEST", CName = "Peachtree Sync test", V = "PTSYNC-VEND", VName = "Peachtree Sync vendor";
  static object X(string type, string reference, string name, string module, uint party, uint gl, decimal main) {
    var x = Activator.CreateInstance(T(type)); Call(x, "LoadDefaults"); var lk = Get(x, "LedgerKey"); Set(lk, "Date", Dt); Set(lk, "RecordNumber", party);
    if (Get(lk, "Module").ToString() != module) throw new Exception("module " + Get(lk, "Module"));
    uint period = (uint)Call(Get(T("GLPeriods"), "Instance"), "GetPeriodForDate", Dt); if (period == 0) throw new Exception("date outside the open years");
    Set(Get(x, "JournalKey"), "Period", period); Set(x, "TrxIsPosted", 0); Set(x, "Reference", reference); Set(x, "Description", name); Set(x, "GLAcntNumber", gl); Set(x, "MainAmount", main); Set(x, "DateDue", Dt.AddDays(30)); return x;
  }
  static object Row(object x, string listProp, string type, decimal amount, uint gl, uint row, uint dist, uint rowType, string desc, string reference, string partyProp, uint party, object item, decimal qty, decimal price) {
    var d = Activator.CreateInstance(T(type)); Set(d, "Amount", amount); Set(d, "GLAcntNumber", gl); Set(d, "RowNumber", row); Set(d, "DistNumber", dist); Set(d, "RowType", rowType); Set(d, "RowDescription", desc);
    Set(d, "InvNumForThisTrx", reference); Set(d, partyProp, party); Set(d, "RowDate", Dt); Set(d, "IncludeinGL", true);
    if (item != null) { Set(d, "ItemRecordNumber", Get(item, "RecordNumber")); Set(d, "Quantity", qty); Set(d, "StockingQuantity", qty); Set(d, "UnitCost", price); Set(d, "StockingUnitCost", rowType == 2 ? 0m : price); if (rowType == 2) Set(d, "IncludeininvLedger", true); }
    var l = Get(x, listProp); l.GetType().GetMethod("Add", new[] { d.GetType() }).Invoke(l, new[] { d }); return d;
  }
  static void ItemRows(object x, string lp, string t, decimal amount, uint gl, uint row, string reference, string pp, uint party, object it, decimal qty, decimal price) {
    string desc = (string)Get(it, "Description"); uint cogs = Convert.ToUInt32(Get(it, "COGSAcctRecordNumber")), inv = Convert.ToUInt32(Get(it, "InvAcctRecordNumber"));
    Row(x, lp, t, amount, gl, row, row, 0, desc, reference, pp, party, it, qty, price); Row(x, lp, t, 0, cogs, row, row, 1, desc, reference, pp, party, it, qty, price); Row(x, lp, t, 0, inv, row, row, 2, desc, reference, pp, party, it, qty, price);
  }
  static void Item(string id, string name, decimal price) {
    var i = Activator.CreateInstance(T("InventoryItem")); var rd = i.GetType().GetMethod("RefreshDefaults", BindingFlags.Public | BindingFlags.Static, null, Type.EmptyTypes, null); if (rd != null) rd.Invoke(null, null);
    Call(i, "LoadDefaults"); Set(i, "ID", id); Set(i, "Class", 0); Set(i, "Description", name); Set(i, "SalesDescription", name); Set(i, "StockingUM", "Each");
    Set(i, "SaleAcctRecordNumber", Acc("40000-00")); Set(i, "COGSAcctRecordNumber", Acc("50000-00")); Set(i, "InvAcctRecordNumber", Acc("12000-00")); Save(i); Console.WriteLine("item saved " + id + " record " + Get(Rec("InventoryItem", id), "RecordNumber"));
  }
  static void Sale(string reference, bool credit) {
    decimal s = credit ? -1 : 1; string type = credit ? "CreditMemo" : "SalesInvoice", lp = type + "Details", t = credit ? "CustomerCreditMemoDetail" : "SalesInvoiceDetail", pp = "CustomerRecordNumber";
    uint c = Convert.ToUInt32(Get(Rec("Customer", Cust), "RecordNumber")), ar = Acc("11000-00"); var x = X(type, reference, CName, "R", c, ar, 207m * s); Set(x, "LastUsedDistNumber", 4);
    Row(x, lp, t, 207m * s, ar, 0, 0, 0, CName, reference, pp, c, null, 0, 0);
    ItemRows(x, lp, t, -150m * s, Acc("40000-00"), 1, reference, pp, c, Rec("InventoryItem", "PTSYNC-ITEM-A"), 3 * s, 50m);
    ItemRows(x, lp, t, -50m * s, Acc("40000-00"), 2, reference, pp, c, Rec("InventoryItem", "PTSYNC-ITEM-B"), 2 * s, 25m);
    Row(x, lp, t, 20m * s, Acc("49000-00"), 3, 3, 0, "Discount", reference, pp, c, null, 0, 0); Row(x, lp, t, -27m * s, Acc("23100-00"), 4, 4, 0, "VAT", reference, pp, c, null, 0, 0);
    Save(x); Console.WriteLine(type + " saved, post order " + Get(x, "PostOrder"));
  }
  static int Main(string[] a) {
    string path = Path.GetFullPath(a[1]).TrimEnd('\\'); if (!Path.GetFileName(path).Equals("ptsyncts", StringComparison.OrdinalIgnoreCase)) { Console.WriteLine("REFUSED"); return 2; }
    AppDomain.CurrentDomain.AssemblyResolve += (s, e) => { var p = Path.Combine(D, new AssemblyName(e.Name).Name + ".dll"); return File.Exists(p) ? Assembly.LoadFrom(p) : null; };
    Environment.SetEnvironmentVariable("PATH", D + ";" + Environment.GetEnvironmentVariable("PATH"));
    BL = Assembly.LoadFrom(Path.Combine(D, "Sage.Peachtree.BusinessLogic.dll")); var ses = Get(T("CompanySession"), "Instance");
    if (!(bool)ses.GetType().GetMethod("LoginExternalUser").Invoke(ses, new object[] { Environment.MachineName, a[0], null, null, path })) return 1;
    object flag = null; int rc = 0;
    try { string cmd = a[2]; if (cmd != "show") flag = Call(ses, "FlagCompanyInUse", false);
      if (cmd == "items") { Item("PTSYNC-ITEM-A", "Sync test item A", 50m); Item("PTSYNC-ITEM-B", "Sync test item B", 25m); }
      else if (cmd == "sale") Sale(a[3], false); else if (cmd == "credit") Sale(a[3], true);
      else if (cmd == "purchase") { uint v = Convert.ToUInt32(Get(Rec("Vendor", V), "RecordNumber")), ap = Acc("20000-00"); var x = X("PurchaseInvoice", a[3], VName, "P", v, ap, -100m); Set(x, "LastUsedDistNumber", 1);
        Row(x, "PurchaseInvoiceDetails", "PurchaseInvoiceDetail", -100m, ap, 0, 0, 0, VName, a[3], "VendorRecordNumber", v, null, 0, 0);
        ItemRows(x, "PurchaseInvoiceDetails", "PurchaseInvoiceDetail", 100m, Acc("50000-00"), 1, a[3], "VendorRecordNumber", v, Rec("InventoryItem", "PTSYNC-ITEM-A"), 5, 20m); Save(x); Console.WriteLine("purchase saved, post order " + Get(x, "PostOrder")); }
      else { var s = ""; foreach (var id in new[] { "11000-00", "40000-00", "49000-00", "23100-00", "12000-00", "50000-00", "20000-00" }) s += id + "=" + Call(Rec("Account", id), "GetPeriodEndingBalance", 17u) + "  "; Console.WriteLine(s);
        Console.WriteLine("customer balance=" + Get(Rec("Customer", Cust), "Balance") + "  vendor balance=" + Get(Rec("Vendor", V), "Balance"));
        foreach (var id in new[] { "PTSYNC-ITEM-A", "PTSYNC-ITEM-B" }) if ((bool)Call(T("InventoryItem"), "DoesInventoryItemExist", id)) { var i = Rec("InventoryItem", id); Console.WriteLine(id + " class=" + Get(i, "Class") + " onHand=" + Get(i, "QuantityOnHand")); }
        foreach (var t in new[] { "SalesInvoiceList", "CreditMemoList", "PurchaseInvoiceList" }) foreach (var x in ((IEnumerable)Activator.CreateInstance(T(t))).Cast<object>().Where(x => ((Get(x, "Reference") as string) ?? "").StartsWith("PTSYNC-I-"))) Console.WriteLine(t + " " + Get(x, "Reference") + " amount=" + Get(x, "MainAmount") + " posted=" + Get(x, "TrxIsPosted") + " completed=" + Get(x, "CompletedDate")); }
    } catch (Exception x) { Console.WriteLine("ERROR " + x); rc = 1; }
    finally { if (flag != null) flag.GetType().GetMethod("End", Type.EmptyTypes).Invoke(flag, null); Call(ses, "LogoutExternalUser"); }
    return rc;
  }
}
