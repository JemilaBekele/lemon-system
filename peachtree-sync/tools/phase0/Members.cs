using System; using System.IO; using System.Linq; using System.Reflection;
class M { static void Main(string[] a) {
  const string Dir = @"C:\Program Files (x86)\Sage Software\Peachtree";
  AppDomain.CurrentDomain.AssemblyResolve += (s, e) => { var n = new AssemblyName(e.Name).Name; var p = Path.Combine(Dir, n + ".dll"); return File.Exists(p) ? Assembly.LoadFrom(p) : null; };
  var bl = Assembly.LoadFrom(Path.Combine(Dir, "Sage.Peachtree.BusinessLogic.dll"));
  var t = bl.GetType(a[0], true);
  foreach (var m in t.GetMembers(BindingFlags.Public|BindingFlags.Instance|BindingFlags.Static).Where(m => a.Length < 2 || System.Text.RegularExpressions.Regex.IsMatch(m.Name, a[1])).OrderBy(m => m.Name)) {
    var p = m as PropertyInfo; var mi = m as MethodInfo;
    if (p != null) Console.WriteLine("prop " + p.PropertyType.Name + " " + p.Name + (p.CanWrite ? " rw" : " r") + "  [" + p.DeclaringType.Name + "]");
    else if (mi != null && !mi.IsSpecialName) Console.WriteLine("meth " + mi.ReturnType.Name + " " + mi.Name + "(" + string.Join(", ", mi.GetParameters().Select(x => x.ParameterType.Name + " " + x.Name)) + ")  [" + mi.DeclaringType.Name + "]");
  }
} }
