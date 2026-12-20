// Runs Peachtree's own SmartPosting engine on ONE company folder (test copy only).
using System; using System.IO; using System.Reflection; using System.Threading;
class Post {
  const string D = @"C:\Program Files (x86)\Sage Software\Peachtree";
  static Type I; static object Call(string m, params object[] a) { try { return I.GetMethod(m).Invoke(null, a); } catch (TargetInvocationException x) { throw x.InnerException; } }
  static int rc = 1;
  static int Main(string[] a) {
    string path = Path.GetFullPath(a[0]).TrimEnd('\\');
    if (!Path.GetFileName(path).Equals("ptsyncts", StringComparison.OrdinalIgnoreCase)) { Console.WriteLine("REFUSED: only the test copy ptsyncts"); return 2; }
    Environment.SetEnvironmentVariable("PATH", D + ";" + Environment.GetEnvironmentVariable("PATH")); Environment.CurrentDirectory = D;
    AppDomain.CurrentDomain.AssemblyResolve += (s, e) => { var p = Path.Combine(D, new AssemblyName(e.Name).Name + ".dll"); return File.Exists(p) ? Assembly.LoadFrom(p) : null; };
    var asm = Assembly.LoadFrom(Path.Combine(D, "Sage.Peachtree.SmartPostingInterop.dll"));
    I = asm.GetType("Sage.Peachtree.SmartPostingInterop.SmartPostingInterop", true); var PI = asm.GetType("Sage.Peachtree.SmartPostingInterop.PostingInfo", true);
    Call("SetupConfig", true, true); Call("StoreDBEngineThreadData"); Console.WriteLine("config ok");
    var t = new Thread(() => { try {
      Call("SetDBEngineThreadData");
      Console.WriteLine("InitializePAW " + Call("InitializePAW")); Console.WriteLine("InitializeGlobalDB " + Call("InitializeGlobalDB"));
      bool open = (bool)Call("OpenCompany", path); Console.WriteLine("OpenCompany " + open);
      if (open) { try {
        var info = Activator.CreateInstance(PI); PI.GetField("ThrottleLimit").SetValue(info, 50); PI.GetField("ThrottleBreakPoint").SetValue(info, 100);
        Call("PostAll", info); foreach (var f in PI.GetFields()) Console.WriteLine("  " + f.Name + " = " + f.GetValue(info)); rc = 0;
      } finally { Console.WriteLine("CloseCompany " + Call("CloseCompany")); } }
    } catch (Exception x) { Console.WriteLine("ERROR " + x); } });
    t.SetApartmentState(ApartmentState.STA); t.Start();
    if (!t.Join(90000)) { Console.WriteLine("TIMEOUT"); Environment.Exit(3); }
    return rc;
  }
}
