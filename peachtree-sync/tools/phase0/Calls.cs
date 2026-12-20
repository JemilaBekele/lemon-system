using System; using System.Collections.Generic; using System.IO; using System.Linq; using System.Reflection; using System.Reflection.Emit; using System.Text.RegularExpressions;
class C {
  static Dictionary<short, OpCode> ops = new Dictionary<short, OpCode>();
  static string[] dirs;
  static int Main(string[] a) {
    // a[0]=assembly path, a[1]=type regex, a[2]=method regex
    dirs = new[] { Path.GetDirectoryName(a[0]), @"C:\Program Files (x86)\Sage Software\Peachtree", @"C:\Program Files (x86)\Sage Software\Integration Services\bin" };
    AppDomain.CurrentDomain.AssemblyResolve += (s, e) => { var n = new AssemblyName(e.Name).Name; foreach (var d in dirs) { var p = Path.Combine(d, n + ".dll"); if (File.Exists(p)) return Assembly.LoadFrom(p); } return null; };
    foreach (var f in typeof(OpCodes).GetFields(BindingFlags.Public | BindingFlags.Static)) { var o = (OpCode)f.GetValue(null); ops[o.Value] = o; }
    var asm = Assembly.LoadFrom(a[0]);
    Type[] types; try { types = asm.GetTypes(); } catch (ReflectionTypeLoadException ex) { types = ex.Types.Where(t => t != null).ToArray(); }
    var tr = new Regex(a[1]); var mr = new Regex(a[2]);
    foreach (var t in types.Where(t => tr.IsMatch(t.FullName)))
      foreach (var m in t.GetMethods(BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance | BindingFlags.Static | BindingFlags.DeclaredOnly).Cast<MethodBase>().Concat(t.GetConstructors(BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance | BindingFlags.Static)))
      {
        if (!mr.IsMatch(m.Name)) continue;
        var body = m.GetMethodBody(); if (body == null) continue;
        Console.WriteLine("### " + t.FullName + "." + m.Name + "(" + string.Join(", ", m.GetParameters().Select(p => p.ParameterType.Name)) + ")");
        var il = body.GetILAsByteArray(); int i = 0;
        while (i < il.Length) {
          OpCode op; short v = il[i];
          if (v == 0xFE) { v = (short)(0xFE00 | il[i + 1]); i += 2; } else i += 1;
          op = ops[v];
          int size = 0;
          switch (op.OperandType) {
            case OperandType.InlineNone: size = 0; break;
            case OperandType.ShortInlineBrTarget: case OperandType.ShortInlineI: case OperandType.ShortInlineVar: size = 1; break;
            case OperandType.InlineVar: size = 2; break;
            case OperandType.InlineI8: case OperandType.InlineR: size = 8; break;
            case OperandType.InlineSwitch: size = 4 + 4 * BitConverter.ToInt32(il, i); break;
            default: size = 4; break;
          }
          if (op.OperandType == OperandType.InlineMethod) {
            int tok = BitConverter.ToInt32(il, i);
            try { var r = m.Module.ResolveMethod(tok, t.IsGenericType ? t.GetGenericArguments() : null, m.IsGenericMethod ? m.GetGenericArguments() : null);
              Console.WriteLine("  " + op.Name + " " + r.DeclaringType.Name + "." + r.Name + "(" + string.Join(", ", r.GetParameters().Select(p => p.ParameterType.Name)) + ")"); }
            catch (Exception ex) { Console.WriteLine("  " + op.Name + " ?" + tok.ToString("X") + " " + ex.GetType().Name); }
          } else if (op.OperandType == OperandType.InlineString) {
            Console.WriteLine("  ldstr \"" + m.Module.ResolveString(BitConverter.ToInt32(il, i)) + "\"");
          }
          i += size;
        }
      }
    return 0;
  }
}
