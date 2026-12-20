using System; using System.Runtime.InteropServices; using System.Text;
class D {
  const string DLL = @"C:\Program Files (x86)\Pervasive Software\PSQL\bin\w3dbav80.dll";
  [DllImport(DLL)] static extern int PvStart(int r);
  [DllImport(DLL)] static extern int PvStop(ref int r);
  [DllImport(DLL, CharSet=CharSet.Ansi)] static extern int PvConnectServer(string server, string user, string pw, out int h);
  [DllImport(DLL)] static extern int PvDisconnect(int h);
  [DllImport(DLL)] static extern int PvGetDbNamesData(int h, out uint count);
  [DllImport(DLL)] static extern int PvFreeDbNamesData(int h);
  [DllImport(DLL)] static extern int PvGetDbName(int h, uint seq, ref uint size, StringBuilder name);
  [DllImport(DLL, CharSet=CharSet.Ansi)] static extern int PvGetDbFlags(int h, string name, out uint flags);
  [DllImport(DLL, CharSet=CharSet.Ansi)] static extern int PvGetDbDataPath(int h, string name, ref uint size, StringBuilder path);
  [DllImport(DLL, CharSet=CharSet.Ansi)] static extern int PvGetDbDictionaryPath(int h, string name, ref uint size, StringBuilder path);
  [DllImport(DLL, CharSet=CharSet.Ansi)] static extern int PvCreateDatabase(int h, string name, string dict, string data, uint flags);
  [DllImport(DLL, CharSet=CharSet.Ansi)] static extern int PvDropDatabase(int h, string name, uint options);
  static int Main(string[] a) {
    Console.WriteLine("PvStart " + PvStart(0));
    int h; int r = PvConnectServer(a[0], "", "", out h); Console.WriteLine("Connect " + r + " h=" + h); if (r != 0) return 1;
    try {
      if (a[1] == "list") {
        uint n; Console.WriteLine("names " + PvGetDbNamesData(h, out n) + " count=" + n);
        for (uint i = 1; i <= n; i++) { var sb = new StringBuilder(256); uint sz = 256; PvGetDbName(h, i, ref sz, sb); string name = sb.ToString();
          uint fl; PvGetDbFlags(h, name, out fl); var dp = new StringBuilder(512); uint s1 = 512; PvGetDbDataPath(h, name, ref s1, dp); var dc = new StringBuilder(512); uint s2 = 512; PvGetDbDictionaryPath(h, name, ref s2, dc);
          Console.WriteLine(string.Format("{0,-22} flags=0x{1:X} dict={2} data={3}", name, fl, dc, dp)); }
        PvFreeDbNamesData(h);
      } else if (a[1] == "create") { Console.WriteLine("create " + PvCreateDatabase(h, a[2], a[3], a[3], Convert.ToUInt32(a[4], 16))); }
      else if (a[1] == "drop") { Console.WriteLine("drop " + PvDropDatabase(h, a[2], 0)); }
    } finally { PvDisconnect(h); int x = 0; PvStop(ref x); }
    return 0;
  }
}
