// Progress Float for Windows: the progress card in a small always-on-top window docked above the
// Claude Desktop Chat input, like Progress Float on macOS. Built with the C# compiler that ships
// with Windows (build.ps1), nothing to download.
//
// How it works:
// - runs chat/server.mjs --http 4478 (127.0.0.1 only), which serves the card page;
// - shows the page in a Microsoft Edge app window (own profile under %LOCALAPPDATA%\ProgressFloat),
//   with the title bar cut off, no taskbar button, never taking the focus, always on top;
// - follows the Claude window (moves, resizes, DPI) and shows only while Claude is in front.
// Claude Desktop on Windows does not expose its page to UI Automation, so the Chat/Code tab comes
// from the Chat card itself (~/.claude/progress-chat-vis.json): "hidden" = Code tab or another
// view, "gone" = the card left the page (other conversation: one line while a task runs).
// C# 5 only (csc 4.x): no string interpolation, no ?. operator.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

static class W {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint f);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern int SetWindowRgn(IntPtr h, IntPtr rgn, bool redraw);
  [DllImport("gdi32.dll")] public static extern IntPtr CreateRoundRectRgn(int x1, int y1, int x2, int y2, int w, int h);
  [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")] public static extern IntPtr GetWindowLongPtr(IntPtr h, int i);
  [DllImport("user32.dll", EntryPoint = "SetWindowLongPtrW")] public static extern IntPtr SetWindowLongPtr(IntPtr h, int i, IntPtr v);
  [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr v);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out RECT r, int size);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [DllImport("user32.dll")] public static extern IntPtr SetParent(IntPtr child, IntPtr parent);
  public const int GWL_EXSTYLE = -20, GWL_STYLE = -16;
  public const long WS_CHILD = 0x40000000, WS_POPUP = 0x80000000L, WS_CAPTION = 0xC00000, WS_THICKFRAME = 0x40000;
  public const long WS_EX_TOOLWINDOW = 0x80, WS_EX_APPWINDOW = 0x40000, WS_EX_NOACTIVATE = 0x8000000;
  public static readonly IntPtr TOPMOST = new IntPtr(-1);
  public const uint SWP_NOACTIVATE = 0x10, SWP_NOMOVE = 0x2, SWP_NOSIZE = 0x1, SWP_FRAMECHANGED = 0x20, SWP_NOZORDER = 0x4;
  public const int SW_HIDE = 0, SW_SHOWNOACTIVATE = 4;

  public static string Text(IntPtr h) { var s = new StringBuilder(256); GetWindowText(h, s, 256); return s.ToString(); }
  public static string Cls(IntPtr h) { var s = new StringBuilder(256); GetClassName(h, s, 256); return s.ToString(); }
  public static uint Pid(IntPtr h) { uint p; GetWindowThreadProcessId(h, out p); return p; }
  // The visible frame (without the invisible resize borders Windows adds around windows).
  public static Rectangle Frame(IntPtr h) {
    RECT r;
    if (DwmGetWindowAttribute(h, 9, out r, Marshal.SizeOf(typeof(RECT))) != 0) GetWindowRect(h, out r);
    return Rectangle.FromLTRB(r.L, r.T, r.R, r.B);
  }
  public static Rectangle Outer(IntPtr h) { RECT r; GetWindowRect(h, out r); return Rectangle.FromLTRB(r.L, r.T, r.R, r.B); }
}

// Borderless, always on top, no taskbar button, never takes the focus.
class HostForm : Form {
  public HostForm() {
    FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; StartPosition = FormStartPosition.Manual;
    BackColor = Color.FromArgb(38, 38, 36); Text = "Progress Float host"; Bounds = new Rectangle(-32000, -32000, 400, 160);
  }
  protected override bool ShowWithoutActivation { get { return true; } }
  protected override CreateParams CreateParams {
    get { var cp = base.CreateParams; cp.ExStyle |= 0x80 | 0x8 | 0x8000000; return cp; }   // TOOLWINDOW | TOPMOST | NOACTIVATE
  }
}

class FloatApp : ApplicationContext {
  const int PORT = 4478;
  // Spots measured on Claude Desktop's Chat (in DIP, same page as on macOS): the input box (766 wide)
  // is centred in the area right of the sidebar (open: +139 from the window centre, collapsed: +24),
  // its top 82 above the window bottom; the card sits 8 above it.
  static readonly int[] SPOTS = { 139, 24 };
  const int DEF_DY = 90, DEF_W = 766;

  static string Env(string k, string d) { var v = Environment.GetEnvironmentVariable(k); return string.IsNullOrEmpty(v) ? d : v; }
  static readonly string HERE = AppDomain.CurrentDomain.BaseDirectory;
  static readonly string HOME = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
  static readonly string DATA = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "ProgressFloat");
  static readonly string SERVER = Env("PROGRESS_CHAT_SERVER", Path.GetFullPath(Path.Combine(HERE, "..", "server.mjs")));
  static readonly string VIS_FILE = Env("PROGRESS_CHAT_VIS", Path.Combine(HOME, ".claude", "progress-chat-vis.json"));
  static readonly string PREFS = Path.Combine(DATA, "prefs.txt");

  Process server;
  bool quitting;
  IntPtr edge = IntPtr.Zero;      // the Edge app window that shows the card
  uint edgePid;
  DateTime edgeLaunchedAt = DateTime.MinValue;
  IntPtr claude = IntPtr.Zero;
  NotifyIcon tray;
  HostForm host;
  System.Windows.Forms.Timer timer;

  // Placement and state.
  int dx = SPOTS[0];
  bool shown, manualHidden;
  int contentH = 160;               // CSS px the card asked for (after smoothing)
  int? shrinkTo; DateTime shrinkSince;
  Rectangle lastTarget = Rectangle.Empty;
  int capPx = -1;                   // Edge title bar height (physical px) cut off by the region
  // From the server (/float): the page's size, mode and update counter.
  volatile int pageSize; volatile string pageMode = "work"; volatile int pageWake;
  int seenWake = -1;
  bool compactSent; bool compactNow;
  string vis = ""; DateTime visStamp;
  DateTime lastPoll = DateTime.MinValue; volatile bool polling;

  public FloatApp() {
    Directory.CreateDirectory(DATA);
    LoadPrefs();
    StartServer();
    host = new HostForm();
    var unused = host.Handle;   // create the window now (hidden)
    tray = new NotifyIcon { Icon = MakeIcon(), Text = "Progress Float", Visible = true };
    var menu = new ContextMenuStrip();
    menu.Items.Add("Afficher / masquer", null, delegate { manualHidden = shown; Tick(); });
    menu.Items.Add("Replacer : barre latérale ouverte", null, delegate { dx = SPOTS[0]; SavePrefs(); manualHidden = false; lastTarget = Rectangle.Empty; Tick(); });
    menu.Items.Add("Replacer : barre latérale fermée", null, delegate { dx = SPOTS[1]; SavePrefs(); manualHidden = false; lastTarget = Rectangle.Empty; Tick(); });
    menu.Items.Add("Recharger", null, delegate { PostFloat("{\"from\":\"helper\",\"reload\":true}"); });
    menu.Items.Add(new ToolStripSeparator());
    menu.Items.Add("Quitter Progress Float", null, delegate { Quit(); });
    tray.ContextMenuStrip = menu;
    tray.MouseClick += delegate(object s, MouseEventArgs e) { if (e.Button == MouseButtons.Left) { manualHidden = shown; Tick(); } };
    timer = new System.Windows.Forms.Timer { Interval = 120 };
    timer.Tick += delegate { try { Tick(); } catch (Exception ex) { Log("tick: " + ex.Message); } };
    timer.Start();
    Log("launch, server " + SERVER);
  }

  static Icon MakeIcon() {
    var b = new Bitmap(32, 32);
    using (var g = Graphics.FromImage(b)) {
      g.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
      g.Clear(Color.Transparent);
      using (var p = new Pen(Color.FromArgb(34, 197, 94), 4)) g.DrawEllipse(p, 3, 3, 26, 26);
      using (var br = new SolidBrush(Color.FromArgb(34, 197, 94))) g.FillEllipse(br, 10, 10, 12, 12);
    }
    return Icon.FromHandle(b.GetHicon());
  }

  // ---------- prefs + log ----------
  void LoadPrefs() { try { int v; if (int.TryParse(File.ReadAllText(PREFS).Trim(), out v)) dx = v; } catch { } }
  void SavePrefs() { try { File.WriteAllText(PREFS, dx.ToString()); } catch { } }
  static void Log(string s) {
    try { File.AppendAllText(Path.Combine(DATA, "events.log"), DateTime.Now.ToString("s") + " " + s + Environment.NewLine); } catch { }
  }

  // ---------- server ----------
  static string FindNode() {
    var env = Environment.GetEnvironmentVariable("PROGRESS_FLOAT_NODE");
    if (!string.IsNullOrEmpty(env) && File.Exists(env)) return env;
    foreach (var dir in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(';')) {
      try { var p = Path.Combine(dir.Trim(), "node.exe"); if (File.Exists(p)) return p; } catch { }
    }
    var pf = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "nodejs", "node.exe");
    return File.Exists(pf) ? pf : "node.exe";
  }

  void StartServer() {
    try {
      var psi = new ProcessStartInfo(FindNode(), "--experimental-strip-types --no-warnings \"" + SERVER + "\" --http " + PORT) {
        UseShellExecute = false, CreateNoWindow = true, WindowStyle = ProcessWindowStyle.Hidden,
      };
      server = Process.Start(psi);
      server.EnableRaisingEvents = true;
      // If the server stops (port taken, crash), start it again: the card would freeze otherwise.
      server.Exited += delegate { if (!quitting) { Log("card server stopped: restarting"); Thread.Sleep(2000); StartServer(); } };
    } catch (Exception e) { Log("server failed: " + e.Message); }
  }

  string Http(string method, string body) {
    var req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + PORT + "/float");
    req.Method = method; req.Timeout = 800; req.Proxy = null;
    req.Headers["x-progress-float"] = "1";
    if (body != null) {
      req.ContentType = "application/json";
      var bytes = Encoding.UTF8.GetBytes(body);
      using (var s = req.GetRequestStream()) s.Write(bytes, 0, bytes.Length);
    }
    using (var res = (HttpWebResponse)req.GetResponse())
    using (var r = new StreamReader(res.GetResponseStream())) return r.ReadToEnd();
  }
  void PostFloat(string body) { ThreadPool.QueueUserWorkItem(delegate { try { Http("POST", body); } catch { } }); }

  static int JInt(string j, string k, int d) { var m = Regex.Match(j, "\"" + k + "\":(-?\\d+)"); return m.Success ? int.Parse(m.Groups[1].Value) : d; }
  static string JStr(string j, string k) { var m = Regex.Match(j, "\"" + k + "\":\"([^\"]*)\""); return m.Success ? m.Groups[1].Value : ""; }

  void Poll() {
    if (polling || (DateTime.Now - lastPoll).TotalMilliseconds < 300) return;
    polling = true; lastPoll = DateTime.Now;
    ThreadPool.QueueUserWorkItem(delegate {
      try { var j = Http("GET", null); pageSize = JInt(j, "size", 0); var m = JStr(j, "mode"); if (m != "") pageMode = m; pageWake = JInt(j, "wake", 0); }
      catch { }
      finally { polling = false; }
    });
  }

  // ---------- Edge window ----------
  static string FindBrowser() {
    var env = Environment.GetEnvironmentVariable("PROGRESS_FLOAT_BROWSER");
    if (!string.IsNullOrEmpty(env) && File.Exists(env)) return env;
    foreach (var root in new[] { Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles) }) {
      var p = Path.Combine(root, "Microsoft", "Edge", "Application", "msedge.exe");
      if (File.Exists(p)) return p;
    }
    return "msedge.exe";
  }

  IntPtr FindEdgeWindow() {
    IntPtr found = IntPtr.Zero;
    W.EnumWindows(delegate(IntPtr h, IntPtr l) {
      if (W.Cls(h) == "Chrome_WidgetWin_1" && W.Text(h).StartsWith("Progress Float")) { found = h; return false; }
      return true;
    }, IntPtr.Zero);
    return found;
  }

  void EnsureEdge(Rectangle target) {
    if (edge != IntPtr.Zero && W.IsWindow(edge)) return;
    edge = FindEdgeWindow();
    if (edge != IntPtr.Zero) { AdoptEdge(); return; }
    if ((DateTime.Now - edgeLaunchedAt).TotalSeconds < 8) return;
    edgeLaunchedAt = DateTime.Now;
    var args = "--app=\"http://127.0.0.1:" + PORT + "/?pf=win\" --user-data-dir=\"" + Path.Combine(DATA, "browser") + "\"" +
      " --no-first-run --no-default-browser-check --disable-extensions --disable-sync --disable-features=Translate,msEdgeSidebarV2" +
      " --window-size=" + Math.Max(320, target.Width) + "," + Math.Max(120, target.Height) + " --window-position=-32000,-32000";
    try { Process.Start(new ProcessStartInfo(FindBrowser(), args) { UseShellExecute = false }); Log("edge launched"); }
    catch (Exception e) { Log("edge failed: " + e.Message); }
  }

  // The Edge window goes inside the host (a child window): the host crops Edge's title bar and
  // borders (Chromium resets any clip region set on its own window) and is the always-on-top,
  // no-taskbar, never-focused window.
  void AdoptEdge() {
    edgePid = W.Pid(edge);
    long st = W.GetWindowLongPtr(edge, W.GWL_STYLE).ToInt64();
    st = (st | W.WS_CHILD) & ~(W.WS_POPUP | W.WS_CAPTION | W.WS_THICKFRAME);
    W.SetWindowLongPtr(edge, W.GWL_STYLE, new IntPtr(st));
    W.SetParent(edge, host.Handle);
    W.ShowWindow(edge, W.SW_SHOWNOACTIVATE);
    lastTarget = Rectangle.Empty; capPx = -1;
    Log("edge window adopted, pid " + edgePid);
  }

  // ---------- Claude window ----------
  IntPtr FindClaude() {
    if (claude != IntPtr.Zero && W.IsWindow(claude) && W.IsWindowVisible(claude)) return claude;
    var pids = new HashSet<uint>();
    foreach (var p in Process.GetProcessesByName("claude")) { try { pids.Add((uint)p.Id); } catch { } }
    IntPtr best = IntPtr.Zero; long bestArea = 0;
    W.EnumWindows(delegate(IntPtr h, IntPtr l) {
      if (!W.IsWindowVisible(h) || W.Cls(h) != "Chrome_WidgetWin_1" || !pids.Contains(W.Pid(h))) return true;
      var r = W.Frame(h);
      long a = (long)r.Width * r.Height;
      if (r.Width >= 480 && r.Height >= 360 && a > bestArea) { best = h; bestArea = a; }
      return true;
    }, IntPtr.Zero);
    claude = best;
    return claude;
  }

  // ---------- main loop ----------
  void ReadVis() {
    try {
      var t = File.GetLastWriteTimeUtc(VIS_FILE);
      if (t == visStamp) return;
      visStamp = t;
      vis = JStr(File.ReadAllText(VIS_FILE), "vis");
    } catch { vis = ""; }
  }

  void Tick() {
    Poll();
    ReadVis();
    var c = FindClaude();
    bool resting = pageMode == "rest";
    // A new card update brings a window the user hid back.
    if (seenWake >= 0 && pageWake > seenWake) manualHidden = false;
    seenWake = pageWake;

    // Compact (one line): the task is done or idle, or the Chat shows another conversation.
    bool compact = resting || vis == "gone";
    if (compact != compactNow || !compactSent) {
      compactNow = compact; compactSent = true;
      PostFloat("{\"from\":\"helper\",\"compact\":" + (compact ? "true" : "false") + "}");
    }

    // Smooth the height: grow at once, shrink only after the smaller size held for 1.5 s.
    int want = pageSize > 0 ? pageSize : contentH;
    if (want > contentH) { contentH = want; shrinkTo = null; }
    else if (want < contentH) {
      if (shrinkTo == null || shrinkTo.Value != want) { shrinkTo = want; shrinkSince = DateTime.Now; }
      else if ((DateTime.Now - shrinkSince).TotalSeconds > 1.5) { contentH = want; shrinkTo = null; }
    } else shrinkTo = null;

    Rectangle target = Rectangle.Empty;
    if (c != IntPtr.Zero && !W.IsIconic(c)) {
      var a = W.Frame(c);
      double s = W.GetDpiForWindow(c) / 96.0; if (s <= 0) s = 1;
      int w = (int)Math.Min(DEF_W * s, a.Width - 16 * s);
      int h = (int)Math.Min(Math.Max(contentH, 30) * s, Math.Max(120 * s, a.Height - DEF_DY * s - 60 * s));
      int x = (int)Math.Round(a.Left + a.Width / 2.0 + dx * s - w / 2.0);
      x = Math.Max(a.Left + (int)(8 * s), Math.Min(x, a.Right - w - (int)(8 * s)));
      int bottom = a.Bottom - (int)Math.Round(DEF_DY * s);
      target = new Rectangle(x, bottom - h, w, h);
    }
    // Test: PROGRESS_FLOAT_TEST="x,y,w" (physical px, bottom-left corner) shows it there whatever Claude does.
    var test = Environment.GetEnvironmentVariable("PROGRESS_FLOAT_TEST");
    if (!string.IsNullOrEmpty(test)) {
      var p = test.Split(',');
      int th = Math.Max(contentH, 30);
      target = new Rectangle(int.Parse(p[0]), int.Parse(p[1]) - th, int.Parse(p[2]), th);
    }
    EnsureEdge(target);
    if (edge == IntPtr.Zero || !W.IsWindow(edge)) return;

    var fg = W.GetForegroundWindow();
    uint fgPid = W.Pid(fg);
    bool claudeFront = c != IntPtr.Zero && (W.Pid(c) == fgPid || fg == edge || fgPid == edgePid || IsClaudePid(fgPid));
    // Only with a Chat card in sight ("visible"), or a running task from another conversation
    // ("gone"); unknown or "hidden" (Code tab) keeps it out of the way.
    bool wantShown = !manualHidden && claudeFront && !target.IsEmpty && (vis == "visible" || (vis == "gone" && !resting));
    if (!string.IsNullOrEmpty(test)) wantShown = !manualHidden;

    if (wantShown) Place(target);
    if (wantShown != shown) {
      shown = wantShown;
      Log((shown ? "show" : "hide") + " (vis " + (vis == "" ? "?" : vis) + ", claude in front " + claudeFront + ", " + pageMode + ")");
      W.ShowWindow(host.Handle, shown ? W.SW_SHOWNOACTIVATE : W.SW_HIDE);
      if (shown) W.SetWindowPos(host.Handle, W.TOPMOST, 0, 0, 0, 0, W.SWP_NOMOVE | W.SWP_NOSIZE | W.SWP_NOACTIVATE);
    }
  }

  readonly Dictionary<uint, bool> claudePids = new Dictionary<uint, bool>();
  bool IsClaudePid(uint pid) {
    bool v;
    if (claudePids.TryGetValue(pid, out v)) return v;
    try { v = Process.GetProcessById((int)pid).ProcessName.Equals("claude", StringComparison.OrdinalIgnoreCase); } catch { v = false; }
    if (claudePids.Count > 200) claudePids.Clear();
    claudePids[pid] = v;
    return v;
  }

  // The host sits exactly on target; the Edge child inside is moved up by its title bar so only
  // the page shows. Rounded corners come from the host's own region.
  void Place(Rectangle target) {
    if (target == lastTarget) return;
    double s = W.GetDpiForWindow(host.Handle) / 96.0; if (s <= 0) s = 1;
    if (capPx < 0) {
      // Edge's app title bar, in DIP (PROGRESS_FLOAT_CAPTION overrides).
      int dip; if (!int.TryParse(Env("PROGRESS_FLOAT_CAPTION", "33"), out dip)) dip = 33;
      capPx = (int)Math.Round(dip * s);
    }
    W.SetWindowPos(host.Handle, W.TOPMOST, target.Left, target.Top, target.Width, target.Height, W.SWP_NOACTIVATE);
    W.SetWindowPos(edge, IntPtr.Zero, 0, -capPx, target.Width, target.Height + capPx, W.SWP_NOACTIVATE | W.SWP_NOZORDER);
    int rad = (int)(16 * s);
    W.SetWindowRgn(host.Handle, W.CreateRoundRectRgn(0, 0, target.Width + 1, target.Height + 1, rad, rad), true);
    lastTarget = target;
  }

  void Quit() {
    quitting = true;
    timer.Stop();
    tray.Visible = false;
    try { if (edgePid != 0) Process.Start(new ProcessStartInfo("taskkill", "/T /F /PID " + edgePid) { UseShellExecute = false, CreateNoWindow = true }).WaitForExit(3000); } catch { }
    try { if (server != null && !server.HasExited) server.Kill(); } catch { }
    Log("quit");
    ExitThread();
  }

  [STAThread]
  static void Main() {
    bool created;
    using (var m = new Mutex(true, "Local\\ProgressFloatWin", out created)) {
      if (!created) return;
      W.SetProcessDpiAwarenessContext(new IntPtr(-4));   // per-monitor v2: physical pixels everywhere
      Application.EnableVisualStyles();
      Application.Run(new FloatApp());
    }
  }
}
