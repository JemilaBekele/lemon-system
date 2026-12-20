using System; using System.Collections; using System.IO; using System.Linq; using System.Reflection;
class NewInv {
  const string Dir = @"C:\Program Files (x86)\Sage Software\Peachtree";
  static Assembly BL;
  static Type T(string n) { return BL.GetType("Sage.Peachtree.BusinessLogic." + n, false) ?? BL.GetType("Sage.Peachtree.BusinessLogic.Collections." + n, true); }
  static object Get(object o, string p) { var t = o as Type ?? o.GetType(); return t.GetProperty(p, BindingFlags.Public|BindingFlags.Static|BindingFlags.Instance).GetValue(o is Type ? null : o, null); }
  static void Set(object o, string p, object v) { var pi = o.GetType().GetProperty(p); if (pi == null) { Console.WriteLine("(no property " + o.GetType().Name + "." + p + ")"); return; } var tt = Nullable.GetUnderlyingType(pi.PropertyType) ?? pi.PropertyType; if (v != null && !tt.IsInstanceOfType(v)) v = tt.IsEnum ? Enum.Parse(tt, v.ToString()) : Convert.ChangeType(v, tt); pi.SetValue(o, v, null); }
  static void Props(object o, string indent) {
    foreach (var p in o.GetType().GetProperties(BindingFlags.Public|BindingFlags.Instance).OrderBy(p => p.Name)) {
      if (p.GetIndexParameters().Length > 0 || "BlockQueuing IsUnchanged KeyAsBaseType Key MergeRule Parent ParentPropertyName Revision SUAAreaList RequiresATransaction UserReadableName TrackChanges".Split(' ').Contains(p.Name)) continue;
      object v; try { v = p.GetValue(o, null); } catch (Exception ex) { v = "!" + (ex.InnerException ?? ex).GetType().Name; }
      string s = v == null ? "null" : (v is string || v.GetType().IsPrimitive || v is decimal || v is DateTime || v is Guid || v.GetType().IsEnum) ? v.ToString() : "<" + v.GetType().Name + ">";
      if (s == "" || s == "0" || s == "0.000000000" || s == "00000000-0000-0000-0000-000000000000" || s == "null" || s == "False") continue;
      Console.WriteLine(indent + p.Name + " = " + s);
      if (v != null && v.GetType().Name.StartsWith("JournalKey")) Props(v, indent + "    ");
    }
  }
  static object Add(object list, object item) { var m = list.GetType().GetMethods().First(x => x.Name == "Add" && x.GetParameters().Length == 1 && x.GetParameters()[0].ParameterType.IsInstanceOfType(item)); return m.Invoke(list, new[] { item }); }
  static object Line(object inv, decimal amount, uint gl, uint row, uint dist, string desc, decimal qty, decimal price, uint cust, DateTime date, string reference) {
    var d = Activator.CreateInstance(T("SalesInvoiceDetail"));
    Set(d, "Amount", amount); Set(d, "GLAcntNumber", gl); Set(d, "RowNumber", row); Set(d, "DistNumber", dist);
    Set(d, "RowDescription", desc); Set(d, "Quantity", qty); Set(d, "StockingQuantity", qty); Set(d, "UnitCost", price); Set(d, "StockingUnitCost", price);
    Set(d, "CustomerRecordNumber", cust); Set(d, "RowDate", date); Set(d, "IncludeinGL", true); Set(d, "InvNumForThisTrx", reference);
    Add(Get(inv, "SalesInvoiceDetails"), d); return d;
  }
  static string Bal() { var s = ""; foreach (var rn in new[] { 6, 61, 37 }) { var acc = Activator.CreateInstance(T("Account")); acc.GetType().GetMethod("Load", new[] { typeof(int) }).Invoke(acc, new object[] { rn }); s += Get(acc, "ID") + "=" + acc.GetType().GetMethod("GetPeriodEndingBalance").Invoke(acc, new object[] { 17u }) + "  "; } return s; }
  [STAThread] static int Main(string[] a) {
    AppDomain.CurrentDomain.AssemblyResolve += (s, e) => { var n = new AssemblyName(e.Name).Name; var p = Path.Combine(Dir, n + ".dll"); return File.Exists(p) ? Assembly.LoadFrom(p) : null; };
    Environment.SetEnvironmentVariable("PATH", Dir + ";" + Environment.GetEnvironmentVariable("PATH"));
    BL = Assembly.LoadFrom(Path.Combine(Dir, "Sage.Peachtree.BusinessLogic.dll"));
    object session = Get(T("CompanySession"), "Instance");
    if (!(bool)session.GetType().GetMethod("LoginExternalUser").Invoke(session, new object[] { Environment.MachineName, a[0], null, null, a[1] })) { Console.WriteLine("login failed"); return 1; }
    object flag = null;
    try {
      string mode = a[2]; string reference = a[3];
      var date = new DateTime(2010, 3, 15); uint cust = 36; string name = "Peachtree Sync test";
      var inv = Activator.CreateInstance(T("SalesInvoice"));
      var refresh = inv.GetType().GetMethod("RefreshDefaults", BindingFlags.Public|BindingFlags.Static, null, Type.EmptyTypes, null); if (refresh != null) refresh.Invoke(null, null);
      inv.GetType().GetMethod("LoadDefaults", Type.EmptyTypes).Invoke(inv, null);
      if (mode == "delete") { flag = session.GetType().GetMethod("FlagCompanyInUse").Invoke(session, new object[] { false }); Console.WriteLine("before: " + Bal()); T("SalesInvoice").GetMethod("DeleteSalesInvoice", new[] { typeof(Guid) }).Invoke(null, new object[] { new Guid(reference) }); Console.WriteLine("deleted; after: " + Bal()); return 0; }
      if (mode == "balances") { Console.WriteLine(Bal()); return 0; }
      if (mode == "defaults") { Console.WriteLine("=== DEFAULTS"); Props(inv, "  "); return 0; }
      var lk = Get(inv, "LedgerKey"); Set(lk, "Date", date); Set(lk, "RecordNumber", cust); try { Set(lk, "Module", "R"); } catch (Exception ex) { Console.WriteLine("module: " + ex.Message); }
      Set(inv, "Reference", reference); Set(inv, "Description", name); Set(inv, "MainAmount", 115m); Set(inv, "GLAcntNumber", 6u);
      var gp = Get(T("GLPeriods"), "Instance"); var period = (uint)gp.GetType().GetMethod("GetPeriodForDate").Invoke(gp, new object[] { date }); Console.WriteLine("period " + period);
      Set(Get(inv, "JournalKey"), "Period", period); Set(inv, "TrxIsPosted", (ushort)(Environment.GetEnvironmentVariable("POSTED") == "1" ? 1 : 0));
      Set(inv, "DateDue", date.AddDays(30)); Set(inv, "LastUsedDistNumber", 2u);
      Line(inv, 115m, 6, 0, 0, name, 0, 0, cust, date, reference);                 // A/R
      Line(inv, -100m, 61, 1, 1, "Peachtree Sync test line", 2, 50m, cust, date, reference); // income
      Line(inv, -15m, 37, 2, 2, "VAT 15%", 0, 0, cust, date, reference);             // VAT
      Console.WriteLine("=== BEFORE SAVE"); Props(inv, "  ");
      if (mode == "save") { Console.WriteLine("balances before: " + Bal());
        flag = session.GetType().GetMethod("FlagCompanyInUse").Invoke(session, new object[] { false });
        Set(inv, "TransactionAuditDescription", "Peachtree Sync");
        try { inv.GetType().GetMethods().Where(m => m.Name == "Save" && m.GetParameters().Length == 0).OrderByDescending(m => { int dd = 0; for (var t = m.DeclaringType; t != null; t = t.BaseType) dd++; return dd; }).First().Invoke(inv, null); }
        catch (TargetInvocationException ex) { if (ex.InnerException == null || ex.InnerException.GetType().Name != "ValidationException") throw;
          foreach (var p in (IEnumerable)Get(ex.InnerException, "ProblemList")) Console.WriteLine("PROBLEM " + Get(p, "PropertyName") + ": " + Get(p, "Message") + (((bool)Get(p, "HadAnError")) ? " (error)" : " (warning)"));
          return 1;
        }
        Console.WriteLine("=== SAVED; balances after: " + Bal());
        var back = Activator.CreateInstance(T("SalesInvoice")); back.GetType().GetMethod("Load", new[] { typeof(Guid) }).Invoke(back, new object[] { Get(inv, "JournalGUID") });
        Props(back, "  "); int i = 0; foreach (var d in (IEnumerable)Get(back, "SalesInvoiceDetails")) { Console.WriteLine("  --- line " + (i++)); Props(d, "    "); }
      }
    } catch (Exception ex) { Console.WriteLine("ERROR " + (ex is TargetInvocationException && ex.InnerException != null ? ex.InnerException : ex)); }
    finally { if (flag != null) flag.GetType().GetMethod("End", Type.EmptyTypes).Invoke(flag, null); session.GetType().GetMethod("LogoutExternalUser").Invoke(session, null); }
    return 0;
  }
}
