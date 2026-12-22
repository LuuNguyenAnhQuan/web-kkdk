using System;
using System.IO;
using System.Text;
using Bentley.MicroStation;
using Bentley.Interop.MicroStationDGN;
using Bentley.MicroStation.InteropServices;
namespace KkdkKiem {
  [AddIn(MdlTaskID = "KKDKKIEM")]
  public sealed class Main : AddIn {
    private Main(IntPtr d) : base(d) { }
    static string dir = @"D:\Macro\Claude\2026-12-19 - Web KKDK\02_kiem_thu";
    static void Log(string s) { File.AppendAllText(dir + @"\host\log.txt", s + "\r\n"); }
    protected override int Run(string[] args) {
      try {
        var app = Utilities.ComApp;
        foreach (string f in File.ReadAllLines(dir + @"\host\files.txt")) {
          if (f.Trim().Length == 0) continue;
          try {
            bool ghi = f.StartsWith("W_");
            app.OpenDesignFile(dir + @"\out\" + f, !ghi, (MsdV7Action)0);
            int n = 0, l = 0, err = 0; long maxId = 0;
            StringBuilder texts = new StringBuilder();
            ElementEnumerator en = app.ActiveModelReference.Scan(null);
            while (en.MoveNext()) {
              n++;
              try {
                Element e = en.Current;
                if (e.ID > maxId) maxId = e.ID;
                if (!e.IsGraphical) continue;
                Level lv = e.Level;
                if (lv != null && lv.ID == 60 && e.IsTextElement()) { l++; Range3d g = e.Range; texts.Append(e.ID + "\t" + g.Low.X.ToString("R") + "\t" + g.Low.Y.ToString("R") + "\t" + g.High.X.ToString("R") + "\t" + g.High.Y.ToString("R") + "\t" + e.AsTextElement().Text + "\r\n"); }
              } catch (Exception ex) { if (++err <= 3) Log("  loi phan tu " + n + ": " + ex.Message); }
            }
            File.WriteAllText(dir + @"\host\texts_" + f + ".txt", texts.ToString(), Encoding.UTF8);
            Log(f + " | tong=" + n + " nhan_level60=" + l + " loi=" + err + " id_max=" + maxId);
            if (ghi) {
              Point3d a = new Point3d(), b = new Point3d(); b.X = 1;
              LineElement ln = app.CreateLineElement2(null, ref a, ref b);
              app.ActiveModelReference.AddElement(ln);
              Log("  MicroStation tao phan tu moi: id=" + ln.ID);
              app.CadInputQueue.SendKeyin("compress design");
              app.ActiveDesignFile.Save();
            }
          } catch (Exception ex) { Log(f + " LOI " + ex.Message); }
        }
      } catch (Exception ex) { Log("LOI CHUNG " + ex); }
      Log("DONE");
      return 0;
    }
  }
}
