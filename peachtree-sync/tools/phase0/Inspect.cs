using System; using System.IO; using System.Linq; using System.Reflection; using System.Text.RegularExpressions;
class P {
  const string Dir = @"C:\Program Files (x86)\Sage Software\Peachtree";
  static int Main(string[] a) {
    AppDomain.CurrentDomain.AssemblyResolve += (s, e) => { var n = new AssemblyName(e.Name).Name; var p = Path.Combine(Dir, n + ".dll"); return File.Exists(p) ? Assembly.LoadFrom(p) : null; };
    var asmName = a.Length > 2 ? a[2] : "Sage.Peachtree.BusinessLogic";
    var asm = Assembly.LoadFrom(Path.Combine(Dir, asmName + ".dll"));
    Type[] types; try { types = asm.GetTypes(); } catch (ReflectionTypeLoadException ex) { types = ex.Types.Where(t => t != null).ToArray(); }
    var tf = new Regex(a[0], RegexOptions.IgnoreCase); var mf = new Regex(a.Length > 1 ? a[1] : ".", RegexOptions.IgnoreCase);
    foreach (var t in types.Where(t => tf.IsMatch(t.FullName)).OrderBy(t => t.FullName)) {
      if (mf.ToString() == "TYPES") { Console.WriteLine(t.FullName + " : " + (t.BaseType != null ? t.BaseType.Name : "")); continue; }
      foreach (var m in t.GetMembers(BindingFlags.Public | BindingFlags.Instance | BindingFlags.Static | BindingFlags.DeclaredOnly)) {
        if (!mf.IsMatch(m.Name) || m.Name.StartsWith("add_") || m.Name.StartsWith("remove_") || m.Name.StartsWith("get_") || m.Name.StartsWith("set_")) continue;
        string sig;
        var mi = m as MethodInfo; var pi = m as PropertyInfo; var ci = m as ConstructorInfo;
        if (mi != null) sig = (mi.IsStatic ? "static " : "") + mi.ReturnType.Name + " " + mi.Name + "(" + string.Join(", ", mi.GetParameters().Select(x => x.ParameterType.Name + " " + x.Name)) + ")";
        else if (ci != null) sig = "ctor(" + string.Join(", ", ci.GetParameters().Select(x => x.ParameterType.Name + " " + x.Name)) + ")";
        else if (pi != null) sig = "prop " + pi.PropertyType.Name + " " + pi.Name + (pi.CanWrite ? " {rw}" : " {r}");
        else sig = m.MemberType + " " + m.Name;
        Console.WriteLine(t.Name + " :: " + sig);
      }
    }
    return 0;
  }
}
