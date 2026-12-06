using System;
using System.Drawing;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: System.Reflection.AssemblyVersion("2.2.0.0")]
[assembly: System.Reflection.AssemblyFileVersion("2.2.0.0")]
[assembly: System.Reflection.AssemblyInformationalVersion("2.2.0")]

namespace Chaizi
{
    internal static class Program
    {
        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern IntPtr FindWindow(string cls, string title);
        [DllImport("user32.dll")]
        private static extern bool SetForegroundWindow(IntPtr h);
        [DllImport("user32.dll")]
        private static extern bool ShowWindow(IntPtr h, int cmd);
        [DllImport("user32.dll")]
        private static extern bool SetProcessDpiAwarenessContext(IntPtr value);
        [DllImport("user32.dll")]
        private static extern bool SetProcessDPIAware();
        [DllImport("user32.dll")]
        internal static extern uint GetDpiForWindow(IntPtr hwnd);

        public static void Log(string msg)
        {
            var line = DateTime.Now.ToString("s") + " " + msg + Environment.NewLine;
            try
            {
                File.AppendAllText(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "log.txt"), line, Encoding.UTF8);
            }
            catch { }
            try
            {
                var dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Chaizi");
                Directory.CreateDirectory(dir);
                File.AppendAllText(Path.Combine(dir, "log.txt"), line, Encoding.UTF8);
            }
            catch { }
        }

        [STAThread]
        private static void Main(string[] args)
        {
            bool dpiOk = false;
            try { dpiOk = SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { }
            if (!dpiOk) { try { SetProcessDPIAware(); } catch { } }
            AppDomain.CurrentDomain.UnhandledException += delegate(object s, UnhandledExceptionEventArgs e)
            {
                Log("UNHANDLED: " + (e.ExceptionObject as Exception));
            };

            bool created;
            using (var mutex = new Mutex(true, "Chaizi.SingleInstance", out created))
            {
                if (!created)
                {
                    var h = FindWindow(null, "拆字查询");
                    if (h != IntPtr.Zero) { ShowWindow(h, 9); SetForegroundWindow(h); }
                    return;
                }
                try
                {
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Application.Run(new MainForm(args));
                }
                catch (Exception ex)
                {
                    Log("FATAL: " + ex);
                    MessageBox.Show("启动失败：" + ex.Message, "拆字查询");
                }
            }
        }
    }

    internal sealed class MainForm : Form
    {
        // 在线请求：D/E 回退开关 + A/B 节流参数
        // 回退 D/E：把 BrowserLikeNetwork 改为 false（不带 Cookie、不发 Sec-Fetch 头）
        private const bool BrowserLikeNetwork = true;
        // 回退 A：把 MinGapMs 改为 0（关闭同站点请求间隔）；B 的 429 退避仍会生效
        private const int MinGapMs = 1200;
        private static readonly CookieContainer CookieJar = new CookieContainer();
        private static readonly object NetGate = new object();
        private static DateTime _zdicNext = DateTime.MinValue;
        private static DateTime _hygxNext = DateTime.MinValue;
        private static DateTime _zdicBlockedUntil = DateTime.MinValue;
        private static DateTime _hygxBlockedUntil = DateTime.MinValue;

        // 在线结果磁盘缓存：exe 目录 online-cache.tsv，永久保存（不设过期时间与条数上限）
        private static readonly object CacheGate = new object();
        private static bool _cacheLoaded;
        private static string _cacheFile;
        private static readonly System.Collections.Generic.Dictionary<string, CacheRow> ZdicCache =
            new System.Collections.Generic.Dictionary<string, CacheRow>();
        private static readonly System.Collections.Generic.Dictionary<string, CacheRow> HygxCache =
            new System.Collections.Generic.Dictionary<string, CacheRow>();

        private sealed class CacheRow
        {
            public long Ts;
            public string Pinyin;
            public string A;
            public string B;
        }

        private readonly string _webRoot;
        private readonly string _startChar;
        private readonly bool _wantMap;
        private WebView2 _view;
        private CoreWebView2Environment _env;
        private Form _verifyHost;
        private WebView2 _verifyView;
        private static readonly object CookieGate = new object();
        private readonly object _hygxViewGate = new object();
        private bool _fatal;
        private bool _sizeApplied;
        private Size _expectedSize = Size.Empty;
        private const int WM_DPICHANGED = 0x02E0;
        private const int WM_WINDOWPOSCHANGING = 0x0046;
        private const int WM_ENTERSIZEMOVE = 0x0231;
        private const int WM_EXITSIZEMOVE = 0x0232;
        private const int WM_SIZE = 0x0005;
        private const uint SWP_NOSIZE = 0x0001;
        private const uint SWP_NOZORDER = 0x0004;
        private const uint SWP_NOACTIVATE = 0x0010;
        private bool _inDpiChange;
        private bool _applyingBounds;   // 程序自身在改窗口尺寸（初始布局、读档、DPI 迁移）
        private int _curDpi = 96;
        private Size _logicalSize = Size.Empty; // 96 DPI 下的窗口尺寸，跨屏切换以它为基准

        [DllImport("user32.dll")]
        private static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

        [StructLayout(LayoutKind.Sequential)]
        private struct RECT
        {
            public int Left;
            public int Top;
            public int Right;
            public int Bottom;
        }
        private bool _inSizeMove;

        [StructLayout(LayoutKind.Sequential)]
        private struct WINDOWPOS
        {
            public IntPtr hwnd;
            public IntPtr hwndInsertAfter;
            public int x;
            public int y;
            public int cx;
            public int cy;
            public uint flags;
        }

        public MainForm(string[] args)
        {
            _webRoot = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "web");
            MigrateLegacyFiles();
            string first = args != null && args.Length > 0 ? args[0] : null;
            _wantMap = first == "--map";
            _startChar = (_wantMap || first == null) ? null : FirstChar(first);

            Text = "拆字查询";
            AutoScaleMode = AutoScaleMode.None;
            try { this.Icon = System.Drawing.Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
            StartPosition = FormStartPosition.CenterScreen;
            MinimumSize = new Size(760, 500);
            Size = new Size(1000, 700);
            BackColor = Color.FromArgb(250, 248, 244);
            AllowDrop = true;

            _view = new WebView2();
            _view.Dock = DockStyle.Fill;
            Controls.Add(_view);

            Load += OnFormLoad;
            ResizeEnd += delegate
            {
                if (WindowState == FormWindowState.Normal)
                {
                    _expectedSize = Size;
                    UpdateLogicalSize();
                }
            };
            FormClosing += OnClosing;
            DragEnter += OnDragEnter;
            DragDrop += OnDragDrop;
        }

        private void OnFormLoad(object sender, EventArgs e)
        {
            ApplyInitialSize();
            LoadBounds();
            InitAsync();
        }

        private void ApplyInitialSize()
        {
            if (_sizeApplied) return;
            _sizeApplied = true;
            float scale = 1f;
            int dpi = 96;
            try { uint d = Program.GetDpiForWindow(Handle); if (d > 0) { scale = d / 96f; dpi = (int)d; } } catch { }
            if (scale <= 0.1f) { try { scale = DeviceDpi / 96f; dpi = (int)Math.Round(scale * 96); } catch { } }
            _curDpi = dpi > 0 ? dpi : 96;
            var wa = Screen.FromControl(this).WorkingArea;
            int w = Math.Min((int)(1040 * scale), (int)(wa.Width * 0.95));
            int h = Math.Min((int)(720 * scale), (int)(wa.Height * 0.95));
            MinimumSize = new Size(Math.Min((int)(880 * scale), w), Math.Min((int)(560 * scale), h));
            _expectedSize = new Size(w, h);
            _applyingBounds = true;
            try
            {
                Size = new Size(w, h);
                Location = new Point(
                    wa.Left + (wa.Width - w) / 2,
                    wa.Top + (wa.Height - h) / 2);
            }
            finally { _applyingBounds = false; }
            UpdateLogicalSize();
        }

        /// <summary>按当前 DPI 记录「逻辑尺寸」（96 DPI 基准），跨屏切换时用它换算，避免逐次累积放大。</summary>
        private void UpdateLogicalSize()
        {
            RefreshDpi();
            if (_curDpi <= 0 || WindowState != FormWindowState.Normal) return;
            if (Width <= 0 || Height <= 0) return;
            _logicalSize = new Size(
                (int)Math.Round(Width * 96.0 / _curDpi),
                (int)Math.Round(Height * 96.0 / _curDpi));
        }

        /// <summary>始终以窗口当前所在显示器的 DPI 为准，避免依赖可能滞后/缺失的 WM_DPICHANGED。</summary>
        private void RefreshDpi()
        {
            try
            {
                uint d = Program.GetDpiForWindow(Handle);
                if (d > 0) _curDpi = (int)d;
            }
            catch { }
        }

        private async void InitAsync()
        {
            try
            {
                var opts = new CoreWebView2EnvironmentOptions("--disable-backgrounding-occluded-windows --disable-renderer-backgrounding");
                _env = await CoreWebView2Environment.CreateAsync(null, UserDataFolder(), opts);
                await _view.EnsureCoreWebView2Async(_env);
                var core = _view.CoreWebView2;
                core.SetVirtualHostNameToFolderMapping("app.local", _webRoot, CoreWebView2HostResourceAccessKind.Allow);
                core.Settings.IsStatusBarEnabled = false;
                core.Settings.AreDevToolsEnabled = true;
                core.Settings.IsZoomControlEnabled = true;
                // 自定义音形：消息通道按查询实时读文件（只读）
                core.WebMessageReceived += OnWebMessage;
                core.NewWindowRequested += delegate(object s2, CoreWebView2NewWindowRequestedEventArgs ev)
                {
                    ev.Handled = true;
                    try { System.Diagnostics.Process.Start(ev.Uri); } catch { }
                };
                core.NavigationCompleted += delegate(object s, CoreWebView2NavigationCompletedEventArgs ev)
                {
                    if (!ev.IsSuccess) ShowLoadError("页面加载失败，请确认 web 目录完整。");
                };
                var query = new System.Collections.Generic.List<string>();
                query.Add("v=" + DateTime.Now.Ticks.ToString());
                if (_startChar != null) query.Add("c=" + Uri.EscapeDataString(_startChar));
                else if (_wantMap) query.Add("map=1");
                var url = "https://app.local/index.html?" + string.Join("&", query.ToArray());
                _view.Source = new Uri(url);
            }
            catch (Exception ex)
            {
                Program.Log("WebView2 init failed: " + ex);
                FallbackToEdge(ex);
            }
        }

        private void ShowLoadError(string msg)
        {
            MessageBox.Show(this, msg, "拆字查询", MessageBoxButtons.OK, MessageBoxIcon.Warning);
        }

        /* ---------- 用户数据目录（统一放 userdata\，更新时保留这一项即可） ---------- */

        private static string _dataDir;
        private static bool _legacyMigrated;

        private static string DataDir()
        {
            if (_dataDir != null) return _dataDir;
            try
            {
                var dir = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "userdata");
                Directory.CreateDirectory(dir);
                _dataDir = dir;
            }
            catch
            {
                var dir2 = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Chaizi");
                Directory.CreateDirectory(dir2);
                _dataDir = dir2;
            }
            return _dataDir;
        }

        // 旧版把 custom.txt / settings.txt / window.txt / online-cache.tsv 放在 exe 根目录，首次运行时搬进 userdata
        private static void MigrateLegacyFiles()
        {
            if (_legacyMigrated) return;
            lock (typeof(MainForm))
            {
                if (_legacyMigrated) return;
                _legacyMigrated = true;
                MigrateOne("custom.txt");
                MigrateOne("settings.txt");
                MigrateOne("window.txt");
                MigrateOne("online-cache.tsv");
            }
        }

        private static void MigrateOne(string name)
        {
            try
            {
                var target = Path.Combine(DataDir(), name);
                if (File.Exists(target)) return;
                var legacy = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, name);
                if (!File.Exists(legacy))
                    legacy = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Chaizi", name);
                if (!File.Exists(legacy)) return;
                if (string.Equals(legacy, target, StringComparison.OrdinalIgnoreCase)) return;
                File.Move(legacy, target);
            }
            catch { }
        }

        /* ---------- 自定义音形词库（只读） ---------- */

        private static string CustomConfigPath()
        {
            return Path.Combine(DataDir(), "custom.txt");
        }

        private static string ReadCustomPath()
        {
            try
            {
                var p = CustomConfigPath();
                if (!File.Exists(p)) return null;
                var s = File.ReadAllText(p, Encoding.UTF8).Trim().Trim('\uFEFF');
                if (s.Length == 0) return null;
                return Path.IsPathRooted(s) ? s : Path.Combine(AppDomain.CurrentDomain.BaseDirectory, s);
            }
            catch { return null; }
        }

        private static void WriteCustomPath(string path)
        {
            var p = CustomConfigPath();
            var tmp = p + ".tmp";
            File.WriteAllText(tmp, path, new UTF8Encoding(false));
            if (File.Exists(p)) File.Delete(p);
            File.Move(tmp, p);
        }

        /* ---------- 设置（二分表 / 导出目录；音形表仍在 custom.txt） ---------- */

        private static string SettingsFilePath()
        {
            return Path.Combine(DataDir(), "settings.txt");
        }

        private static string ReadSetting(string key)
        {
            try
            {
                var p = SettingsFilePath();
                if (!File.Exists(p)) return null;
                foreach (var lineRaw in File.ReadAllLines(p, Encoding.UTF8))
                {
                    var line = lineRaw.TrimStart('\uFEFF').TrimEnd('\r');
                    if (line.Length == 0 || line[0] == '#') continue;
                    var t = line.IndexOf('\t');
                    if (t <= 0) continue;
                    if (!string.Equals(line.Substring(0, t).Trim(), key, StringComparison.Ordinal)) continue;
                    var v = line.Substring(t + 1).Trim();
                    if (v.Length == 0) return null;
                    return Path.IsPathRooted(v) ? v : Path.Combine(AppDomain.CurrentDomain.BaseDirectory, v);
                }
                return null;
            }
            catch { return null; }
        }

        private static void WriteSetting(string key, string value)
        {
            var p = SettingsFilePath();
            var lines = new System.Collections.Generic.List<string>();
            var found = false;
            try
            {
                if (File.Exists(p))
                {
                    foreach (var lineRaw in File.ReadAllLines(p, Encoding.UTF8))
                    {
                        var line = lineRaw.TrimStart('\uFEFF').TrimEnd('\r');
                        if (line.Length == 0) continue;
                        var t = line.IndexOf('\t');
                        var k = t > 0 ? line.Substring(0, t).Trim() : line.Trim();
                        if (string.Equals(k, key, StringComparison.Ordinal)) { lines.Add(key + "\t" + value); found = true; }
                        else lines.Add(line);
                    }
                }
            }
            catch { }
            if (!found) lines.Add(key + "\t" + value);
            var tmp = p + ".tmp";
            File.WriteAllText(tmp, string.Join("\r\n", lines.ToArray()) + "\r\n", new UTF8Encoding(false));
            if (File.Exists(p)) File.Delete(p);
            File.Move(tmp, p);
        }

        private static string ReadBfPath()
        {
            return ReadSetting("bf");
        }

        private void SendSettingsInfo()
        {
            var ix = ReadCustomPath();
            var bf = ReadBfPath();
            var okIx = ix != null && File.Exists(ix);
            var okBf = bf != null && File.Exists(bf);
            var dir = ReadSetting("export");
            var sb = new StringBuilder();
            sb.Append("{\"cmd\":\"settings.info\",\"ix\":{")
              .Append("\"configured\":").Append(okIx ? "true" : "false")
              .Append(",\"name\":").Append(JsonStr(okIx ? Path.GetFileName(ix) : ""))
              .Append(",\"path\":").Append(JsonStr(ix))
              .Append("},\"bf\":{")
              .Append("\"configured\":").Append(okBf ? "true" : "false")
              .Append(",\"name\":").Append(JsonStr(okBf ? Path.GetFileName(bf) : ""))
              .Append(",\"path\":").Append(JsonStr(bf))
              .Append("},\"exportDir\":").Append(JsonStr(dir)).Append("}");
            SendHostJson(sb.ToString());
        }

        private static string JsonStr(string s)
        {
            if (s == null) return "null";
            var sb = new StringBuilder("\"");
            foreach (var c in s)
            {
                if (c == '"' || c == '\\') { sb.Append('\\'); sb.Append(c); }
                else if (c < 0x20) sb.Append("\\u").Append(((int)c).ToString("x4"));
                else sb.Append(c);
            }
            sb.Append('"');
            return sb.ToString();
        }

        private void SendHostJson(string json)
        {
            try { if (_view.CoreWebView2 != null) _view.CoreWebView2.PostWebMessageAsJson(json); } catch { }
        }

        private void SendCustomInfo()
        {
            var path = ReadCustomPath();
            var ok = path != null && File.Exists(path);
            SendHostJson("{\"cmd\":\"custom.info\",\"configured\":" + (ok ? "true" : "false") +
                ",\"name\":" + JsonStr(ok ? Path.GetFileName(path) : "") +
                ",\"path\":" + JsonStr(path) + "}");
        }

        private void OnWebMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            string raw;
            try { raw = e.WebMessageAsJson; } catch { return; }
            if (raw == null) return;
            if (raw.Length > 0 && raw[0] == '"')
            {
                string s = null;
                try { s = e.TryGetWebMessageAsString(); } catch { }
                if (s != null && s.StartsWith("lookup|", StringComparison.Ordinal)) LookupCustom(s.Substring(7));
                else if (s != null && s.StartsWith("bf|", StringComparison.Ordinal)) LookupBf(s.Substring(3));
                else if (s != null && s.StartsWith("export|", StringComparison.Ordinal)) ExportBatch(s.Substring(7));
                else if (s != null && s.StartsWith("zdic!", StringComparison.Ordinal)) FetchZdic(s.Substring(5), true);
                else if (s != null && s.StartsWith("zdic|", StringComparison.Ordinal)) FetchZdic(s.Substring(5), false);
                else if (s != null && s.StartsWith("hygx!", StringComparison.Ordinal)) FetchHygx(s.Substring(5), true);
                else if (s != null && s.StartsWith("hygx|", StringComparison.Ordinal)) FetchHygx(s.Substring(5), false);
                return;
            }
            if (raw.IndexOf("\"settings.pick.ix\"", StringComparison.Ordinal) >= 0) { PickSettingFile("ix"); return; }
            if (raw.IndexOf("\"settings.pick.bf\"", StringComparison.Ordinal) >= 0) { PickSettingFile("bf"); return; }
            if (raw.IndexOf("\"settings.pick.export\"", StringComparison.Ordinal) >= 0) { PickExportDir(); return; }
            if (raw.IndexOf("\"settings.info\"", StringComparison.Ordinal) >= 0) { SendSettingsInfo(); return; }
            if (raw.IndexOf("\"custom.pick\"", StringComparison.Ordinal) >= 0) { PickCustom(); return; }
            if (raw.IndexOf("\"custom.info\"", StringComparison.Ordinal) >= 0) { SendCustomInfo(); }
        }

        private void SendLookup(string ch, string name, System.Collections.Generic.List<string> codes, string error)
        {
            var sb = new StringBuilder();
            sb.Append("{\"cmd\":\"custom.lookup\",\"ch\":").Append(JsonStr(ch))
              .Append(",\"name\":").Append(JsonStr(name))
              .Append(",\"ok\":").Append(error == null ? "true" : "false")
              .Append(",\"error\":").Append(error == null ? "null" : JsonStr(error))
              .Append(",\"codes\":[");
            if (codes != null)
            {
                for (var i = 0; i < codes.Count; i++)
                {
                    if (i > 0) sb.Append(',');
                    sb.Append(JsonStr(codes[i]));
                }
            }
            sb.Append("]}");
            SendHostJson(sb.ToString());
        }

        // 汉典在线（zdic.net）查询：只取拼音与笔顺编号，用于和本地数据对照
        private void FetchZdic(string ch, bool force)
        {
            if (string.IsNullOrEmpty(ch)) return;
            ThreadPool.QueueUserWorkItem(delegate { FetchZdicWorker(ch, force); });
        }

        private void FetchZdicWorker(string ch, bool force)
        {
            if (!force)
            {
                var cached = CacheGet("zdic", ch);
                if (cached != null) { SendZdicResult(ch, cached.Pinyin, cached.A, null); return; }
            }
            string pinyin = null, bs = null, error = null;
            try
            {
                var wait = BlockedSeconds(ref _zdicBlockedUntil);
                if (wait > 0)
                {
                    error = "请求过快，约 " + wait + " 秒后重试";
                }
                else
                {
                    WaitTurn(ref _zdicNext);
                    var html = FetchHtml("https://www.zdic.net/hans/" + Uri.EscapeDataString(ch), "https://www.zdic.net/");
                    // 多音字在页面里是多个 <span class="meta-pinyin">，全部取回
                    pinyin = AllMatches(html, "class=\"meta-pinyin\"[^>]*>\\s*([^<]+?)\\s*<");
                    bs = FirstMatch(html, "笔顺</span>\\s*<span class=\"meta-value[^\"]*\">\\s*([1-5]+)");
                    if (pinyin == null && bs == null) error = "页面中未找到拼音/笔顺";
                }
            }
            catch (RateLimitedException rex)
            {
                lock (NetGate) _zdicBlockedUntil = DateTime.UtcNow.AddSeconds(rex.RetryAfterSeconds);
                error = "请求过快，约 " + rex.RetryAfterSeconds + " 秒后重试";
            }
            catch (Exception ex)
            {
                error = NetError(ex);
            }
            if (error == null) CachePut("zdic", ch, pinyin, bs, null);
            SendZdicResult(ch, pinyin, bs, error);
        }

        private void SendZdicResult(string ch, string pinyin, string bs, string error)
        {
            var sb = new StringBuilder();
            sb.Append("{\"cmd\":\"zdic.result\",\"ch\":").Append(JsonStr(ch))
              .Append(",\"ok\":").Append(error == null ? "true" : "false")
              .Append(",\"pinyin\":").Append(JsonStr(pinyin))
              .Append(",\"bs\":").Append(JsonStr(bs))
              .Append(",\"error\":").Append(JsonStr(error))
              .Append('}');
            var json = sb.ToString();
            try { _view.BeginInvoke((Action)delegate { SendHostJson(json); }); } catch { }
        }

        // 汉语国学（hanyuguoxue.com）：拼音、笔顺名称、笔顺编码
        private void FetchHygx(string ch, bool force)
        {
            if (string.IsNullOrEmpty(ch)) return;
            ThreadPool.QueueUserWorkItem(delegate { FetchHygxWorker(ch, force); });
        }

        private void FetchHygxWorker(string ch, bool force)
        {
            if (!force)
            {
                var cached = CacheGet("hygx", ch);
                if (cached != null) { SendHygxResult(ch, cached.Pinyin, cached.A, cached.B, null); return; }
            }
            string pinyin = null, names = null, code = null, error = null;
            try
            {
                var wait = BlockedSeconds(ref _hygxBlockedUntil);
                if (wait > 0)
                {
                    error = "请求过快，约 " + wait + " 秒后重试";
                }
                else
                {
                    WaitTurn(ref _hygxNext);
                    // 汉语国学用十进制码位：https://www.hanyuguoxue.com/zidian/zi-30177
                    var cp = char.ConvertToUtf32(ch, 0).ToString();
                    var url = "https://www.hanyuguoxue.com/zidian/zi-" + cp;
                    // 站点会按客户端指纹直接掐断普通 HTTP 请求，这里统一用内嵌 WebView2 取页
                    var html = FetchHygxViaBrowser(url);
                    if (html == null) error = "内嵌浏览器取页失败：请点上方链接在浏览器打开，或稍后点「刷新」重试";
                    else if (IsVerificationPage(html)) error = "站点要求安全验证，内嵌浏览器未能通过；请点上方链接在浏览器打开，或稍后点「刷新」重试";
                    if (error == null)
                    {
                        pinyin = ExtractHygxPinyin(html);
                        // 页面内嵌的 __HYGX_ZIDIAN_DETAIL__ 有 strokeNames（服务端渲染，图片笔顺页也有）
                        var strokes = ParseHygxStrokeNames(html);
                        if (strokes != null)
                        {
                            names = string.Join("、", strokes);
                            var codeSb = new StringBuilder();
                            foreach (var n in strokes) codeSb.Append(StrokeCode(n));
                            code = codeSb.ToString();
                        }
                        if (code == null) code = FirstMatch(html, "笔顺编码</dt>\\s*<dd>\\s*(\\d+)");
                        if (code == null) code = FirstMatch(html, "hygx-zd-stroke-codes__value\">\\s*(\\d+)");
                        if (names == null)
                        {
                            var m = Regex.Match(html, "笔顺名称</dt>\\s*<dd>(.*?)</dd>", RegexOptions.Singleline);
                            names = m.Success ? StripTags(m.Groups[1].Value) : null;
                        }
                        if (pinyin == null && names == null && code == null) error = "页面中未找到拼音/笔顺";
                    }
                }
            }
            catch (RateLimitedException rex)
            {
                lock (NetGate) _hygxBlockedUntil = DateTime.UtcNow.AddSeconds(rex.RetryAfterSeconds);
                error = "请求过快，约 " + rex.RetryAfterSeconds + " 秒后重试";
            }
            catch (Exception ex)
            {
                error = NetError(ex);
            }
            if (error == null) CachePut("hygx", ch, pinyin, names, code);
            SendHygxResult(ch, pinyin, names, code, error);
        }

        private void SendHygxResult(string ch, string pinyin, string names, string code, string error)
        {
            var sb = new StringBuilder();
            sb.Append("{\"cmd\":\"hygx.result\",\"ch\":").Append(JsonStr(ch))
              .Append(",\"ok\":").Append(error == null ? "true" : "false")
              .Append(",\"pinyin\":").Append(JsonStr(pinyin))
              .Append(",\"names\":").Append(JsonStr(names))
              .Append(",\"code\":").Append(JsonStr(code))
              .Append(",\"error\":").Append(JsonStr(error))
              .Append('}');
            var json = sb.ToString();
            try { _view.BeginInvoke((Action)delegate { SendHostJson(json); }); } catch { }
        }

        private static string FetchHtml(string url, string referer)
        {
            try { ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12; } catch { }
            var req = (HttpWebRequest)WebRequest.Create(url);
            req.UserAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/120.0.0.0";
            req.Accept = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";
            req.Referer = referer;
            req.AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate;
            req.Timeout = 8000;
            req.ReadWriteTimeout = 8000;
            try { req.Headers.Add("Accept-Language", "zh-CN,zh;q=0.9,en;q=0.8"); } catch { }
            if (BrowserLikeNetwork)
            {
                // D：复用 Cookie 容器；E：补浏览器常见头
                req.CookieContainer = CookieJar;
                try { req.Headers.Add("Upgrade-Insecure-Requests", "1"); } catch { }
                try { req.Headers.Add("Sec-Fetch-Site", "none"); } catch { }
                try { req.Headers.Add("Sec-Fetch-Mode", "navigate"); } catch { }
                try { req.Headers.Add("Sec-Fetch-Dest", "document"); } catch { }
            }
            HttpWebResponse resp;
            try
            {
                resp = (HttpWebResponse)req.GetResponse();
            }
            catch (WebException wex)
            {
                var hr = wex.Response as HttpWebResponse;
                if (hr != null && (int)hr.StatusCode == 429)
                {
                    var secs = ParseRetryAfter(hr);
                    try { hr.Close(); } catch { }
                    throw new RateLimitedException(secs);
                }
                throw;
            }
            using (resp)
            using (var sr = new StreamReader(resp.GetResponseStream(), Encoding.UTF8))
            {
                return sr.ReadToEnd();
            }
        }

        private sealed class RateLimitedException : Exception
        {
            public readonly int RetryAfterSeconds;
            public RateLimitedException(int seconds) : base("HTTP 429") { RetryAfterSeconds = seconds; }
        }

        private static int ParseRetryAfter(HttpWebResponse hr)
        {
            try
            {
                var v = hr.Headers["Retry-After"];
                if (!string.IsNullOrEmpty(v))
                {
                    int s;
                    if (int.TryParse(v, out s)) return Math.Max(1, Math.Min(300, s));
                    DateTime dt;
                    if (DateTime.TryParse(v, out dt))
                    {
                        var sec = (int)(dt.ToUniversalTime() - DateTime.UtcNow).TotalSeconds;
                        return Math.Max(1, Math.Min(300, sec));
                    }
                }
            }
            catch { }
            return 15;
        }

        private static int BlockedSeconds(ref DateTime until)
        {
            lock (NetGate)
            {
                var s = (int)(until - DateTime.UtcNow).TotalSeconds;
                return s > 0 ? s : 0;
            }
        }

        private static void WaitTurn(ref DateTime next)
        {
            int delay;
            lock (NetGate)
            {
                var now = DateTime.UtcNow;
                var earliest = next;
                delay = now < earliest ? (int)(earliest - now).TotalMilliseconds : 0;
                next = (now > earliest ? now : earliest).AddMilliseconds(MinGapMs);
            }
            if (delay > 0) Thread.Sleep(delay);
        }

        // ---------------- 在线结果磁盘缓存 ----------------
        private static long NowTs()
        {
            return (long)(DateTime.UtcNow - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalSeconds;
        }

        private static string CacheFilePath()
        {
            if (_cacheFile != null) return _cacheFile;
            var candidates = new string[]
            {
                Path.Combine(DataDir(), "online-cache.tsv"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Chaizi", "online-cache.tsv")
            };
            foreach (var p in candidates)
            {
                try
                {
                    var dir = Path.GetDirectoryName(p);
                    if (!string.IsNullOrEmpty(dir) && !Directory.Exists(dir)) Directory.CreateDirectory(dir);
                    using (File.Open(p, FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.ReadWrite)) { }
                    _cacheFile = p;
                    return p;
                }
                catch { }
            }
            _cacheFile = candidates[1];
            return _cacheFile;
        }

        private static void EnsureCacheLoaded()
        {
            if (_cacheLoaded) return;
            lock (CacheGate)
            {
                if (_cacheLoaded) return;
                _cacheLoaded = true;
                try
                {
                    var p = CacheFilePath();
                    if (!File.Exists(p)) return;
                    foreach (var line in File.ReadAllLines(p, Encoding.UTF8))
                    {
                        if (line.Length == 0 || line[0] == '#') continue;
                        var f = line.Split('\t');
                        if (f.Length < 5) continue;
                        long ts;
                        if (!long.TryParse(f[2], out ts)) continue;
                        var row = new CacheRow { Ts = ts, Pinyin = f[3], A = f[4], B = f.Length > 5 ? f[5] : null };
                        if (f[0] == "zdic") ZdicCache[f[1]] = row;
                        else if (f[0] == "hygx") HygxCache[f[1]] = row;
                    }
                }
                catch { }
            }
        }

        private static CacheRow CacheGet(string kind, string ch)
        {
            EnsureCacheLoaded();
            lock (CacheGate)
            {
                var dict = kind == "zdic" ? ZdicCache : HygxCache;
                CacheRow row;
                if (!dict.TryGetValue(ch, out row)) return null;
                return row;
            }
        }

        private static void CachePut(string kind, string ch, string pinyin, string a, string b)
        {
            EnsureCacheLoaded();
            lock (CacheGate)
            {
                var dict = kind == "zdic" ? ZdicCache : HygxCache;
                dict[ch] = new CacheRow { Ts = NowTs(), Pinyin = pinyin, A = a, B = b };
                SaveCache();
            }
        }

        private static void SaveCache()
        {
            try
            {
                var sb = new StringBuilder();
                sb.Append("# Chaizi online cache v1\n");
                foreach (var kv in ZdicCache)
                {
                    sb.Append("zdic\t").Append(kv.Key).Append('\t').Append(kv.Value.Ts).Append('\t')
                      .Append(kv.Value.Pinyin ?? "").Append('\t').Append(kv.Value.A ?? "").Append('\n');
                }
                foreach (var kv in HygxCache)
                {
                    sb.Append("hygx\t").Append(kv.Key).Append('\t').Append(kv.Value.Ts).Append('\t')
                      .Append(kv.Value.Pinyin ?? "").Append('\t').Append(kv.Value.A ?? "").Append('\t')
                      .Append(kv.Value.B ?? "").Append('\n');
                }
                File.WriteAllText(CacheFilePath(), sb.ToString(), new UTF8Encoding(false));
            }
            catch { }
        }

        private static string NetError(Exception ex)
        {
            var wex = ex as WebException;
            if (wex != null)
            {
                var hr = wex.Response as HttpWebResponse;
                return hr != null ? "HTTP " + (int)hr.StatusCode : wex.Message;
            }
            return ex.Message;
        }

        private static string StripTags(string s)
        {
            if (string.IsNullOrEmpty(s)) return null;
            var t = s.Replace("&nbsp;", " ");
            t = Regex.Replace(t, "<[^>]+>", "");
            t = Regex.Replace(t, "\\s+", "");
            return t.Length == 0 ? null : t;
        }

        // 从 window.__HYGX_ZIDIAN_DETAIL__ 的 strokeNames 数组取笔顺名称
        private static string[] ParseHygxStrokeNames(string html)
        {
            var m = Regex.Match(html, "strokeNames:\\[([^\\]]*)\\]");
            if (!m.Success) return null;
            var list = new System.Collections.Generic.List<string>();
            foreach (Match t in Regex.Matches(m.Groups[1].Value, "\"([^\"]*)\""))
            {
                var v = t.Groups[1].Value.Trim();
                if (v.Length > 0) list.Add(v);
            }
            return list.Count == 0 ? null : list.ToArray();
        }

        // 笔画名称 → 五类笔顺编码（横1 竖2 撇3 点/捺4 其余折类5）
        private static char StrokeCode(string name)
        {
            switch (name)
            {
                case "横": case "提": return '1';
                case "竖": case "竖钩": return '2';
                case "撇": return '3';
                case "点": case "捺": return '4';
                default: return '5';
            }
        }

        // 汉语国学的 JS 安全验证页：正文缺失，但 HTTP 200
        private static bool IsVerificationPage(string html)
        {
            if (string.IsNullOrEmpty(html)) return false;
            return html.IndexOf("正在安全验证", StringComparison.Ordinal) >= 0
                || html.IndexOf("acw_sc__v2", StringComparison.Ordinal) >= 0
                || html.IndexOf("正在加载 - 汉语国学", StringComparison.Ordinal) >= 0;
        }

        // 用隐藏的 WebView2 打开页面（真实浏览器内核），取渲染后的 HTML
        private string FetchHygxViaBrowser(string url)
        {
            if (_env == null) return null;
            lock (_hygxViewGate)
            {
                var tcs = new TaskCompletionSource<string>();
                try
                {
                    if (_view == null || !_view.IsHandleCreated) return null;
                    _view.BeginInvoke(new Action(delegate { VerifyHygxOnUi(url, tcs); }));
                }
                catch { return null; }
                try
                {
                    if (!tcs.Task.Wait(12000)) return null;
                    return tcs.Task.Result;
                }
                catch { return null; }
            }
        }

        private async void VerifyHygxOnUi(string url, TaskCompletionSource<string> tcs)
        {
            try
            {
                if (_verifyView == null)
                {
                    _verifyHost = new HiddenForm();
                    _verifyHost.FormBorderStyle = FormBorderStyle.None;
                    _verifyHost.ShowInTaskbar = false;
                    _verifyHost.StartPosition = FormStartPosition.Manual;
                    _verifyHost.Location = new Point(-32000, -32000);
                    _verifyHost.Size = new Size(1100, 820);
                    _verifyView = new WebView2();
                    _verifyView.Dock = DockStyle.Fill;
                    _verifyHost.Controls.Add(_verifyView);
                    _verifyHost.Show();
                    await _verifyView.EnsureCoreWebView2Async(_env);
                    var c0 = _verifyView.CoreWebView2;
                    c0.Settings.AreDevToolsEnabled = false;
                    c0.Settings.AreDefaultContextMenusEnabled = false;
                    c0.Settings.IsStatusBarEnabled = false;
                    c0.NewWindowRequested += delegate(object s, CoreWebView2NewWindowRequestedEventArgs e) { e.Handled = true; };
                    // 拦掉页面里的广告请求，减少加载量，避免拖慢正文
                    c0.AddWebResourceRequestedFilter("*://*.doubleclick.net/*", CoreWebView2WebResourceContext.All);
                    c0.AddWebResourceRequestedFilter("*://*.googlesyndication.com/*", CoreWebView2WebResourceContext.All);
                    c0.AddWebResourceRequestedFilter("*://*.googleadservices.com/*", CoreWebView2WebResourceContext.All);
                    c0.WebResourceRequested += delegate(object s, CoreWebView2WebResourceRequestedEventArgs e)
                    {
                        try { e.Response = _env.CreateWebResourceResponse(null, 403, "Blocked", "text/plain"); } catch { }
                    };
                }
                var core = _verifyView.CoreWebView2;
                var nav = new TaskCompletionSource<bool>();
                EventHandler<CoreWebView2NavigationCompletedEventArgs> h = null;
                h = delegate(object s, CoreWebView2NavigationCompletedEventArgs e) { nav.TrySetResult(true); };
                core.NavigationCompleted += h;
                core.Navigate(url);
                await Task.WhenAny(nav.Task, Task.Delay(8000));
                core.NavigationCompleted -= h;
                for (var i = 0; i < 10; i++)
                {
                    var n = await core.ExecuteScriptAsync("document.querySelectorAll('.hygx-zd-py-text').length");
                    if (!string.IsNullOrEmpty(n) && n != "0" && n != "null") break;
                    await Task.Delay(500);
                }
                var raw = await core.ExecuteScriptAsync("document.documentElement.outerHTML");
                var html = JsStringToText(raw);
                try
                {
                    var cookies = await core.CookieManager.GetCookiesAsync("https://www.hanyuguoxue.com/");
                    lock (CookieGate)
                    {
                        foreach (var ck in cookies)
                        {
                            try { CookieJar.Add(new Uri("https://www.hanyuguoxue.com/"), new Cookie(ck.Name, ck.Value, ck.Path, ck.Domain)); } catch { }
                        }
                    }
                }
                catch { }
                tcs.TrySetResult(html);
            }
            catch (Exception ex)
            {
                Program.Log("hygx verify: " + ex.Message);
                tcs.TrySetResult(null);
            }
        }

        // ExecuteScriptAsync 返回的是 JSON 字符串，还原成文本
        private static string JsStringToText(string json)
        {
            if (string.IsNullOrEmpty(json)) return null;
            if (json.Length < 2 || json[0] != '"') return json;
            var sb = new StringBuilder(json.Length);
            for (var i = 1; i < json.Length - 1; i++)
            {
                var ch = json[i];
                if (ch != '\\') { sb.Append(ch); continue; }
                i++;
                if (i >= json.Length - 1) break;
                var e = json[i];
                switch (e)
                {
                    case 'n': sb.Append('\n'); break;
                    case 'r': sb.Append('\r'); break;
                    case 't': sb.Append('\t'); break;
                    case 'b': sb.Append('\b'); break;
                    case 'f': sb.Append('\f'); break;
                    case '"': sb.Append('"'); break;
                    case '\\': sb.Append('\\'); break;
                    case '/': sb.Append('/'); break;
                    case 'u':
                        if (i + 4 < json.Length)
                        {
                            int code;
                            if (int.TryParse(json.Substring(i + 1, 4), System.Globalization.NumberStyles.HexNumber, null, out code))
                            {
                                sb.Append((char)code);
                                i += 4;
                            }
                        }
                        break;
                    default: sb.Append(e); break;
                }
            }
            return sb.ToString();
        }

        // 不抢焦点、不出现在任务栏的隐藏窗体（放到屏幕外）
        private sealed class HiddenForm : Form
        {
            protected override bool ShowWithoutActivation { get { return true; } }
            protected override CreateParams CreateParams
            {
                get
                {
                    var cp = base.CreateParams;
                    cp.ExStyle |= 0x08000000; // WS_EX_NOACTIVATE
                    return cp;
                }
            }
        }

        // 汉语国学的拼音：优先取标题括号里的读音（服务端渲染稳定），再补 .hygx-zd-py-text / data-pinyin
        private static string ExtractHygxPinyin(string html)
        {
            var list = new System.Collections.Generic.List<string>();
            Action<string> addAll = delegate(string text)
            {
                if (text == null) return;
                foreach (var part in text.Split(new char[] { '、', '，', ',', ' ', '\u00a0' }, StringSplitOptions.RemoveEmptyEntries))
                {
                    var v = part.Trim();
                    if (v.Length > 0 && !list.Contains(v)) list.Add(v);
                }
            };
            addAll(FirstMatch(html, "<title>[^<]*?（([^）]+)）"));
            addAll(AllMatches(html, "class=\"hygx-zd-py-text\">([^<]+)</span>"));
            if (list.Count == 0) addAll(AllMatches(html, "data-pinyin=\"([^\"]+)\""));
            return list.Count == 0 ? null : string.Join(" ", list.ToArray());
        }

        private static string FirstMatch(string html, string pattern)
        {
            try
            {
                var m = Regex.Match(html, pattern);
                return m.Success ? m.Groups[1].Value : null;
            }
            catch { return null; }
        }

        private static string AllMatches(string html, string pattern)
        {
            try
            {
                var list = new System.Collections.Generic.List<string>();
                foreach (Match m in Regex.Matches(html, pattern))
                {
                    var v = m.Groups[1].Value.Trim();
                    if (v.Length > 0 && !list.Contains(v)) list.Add(v);
                }
                return list.Count == 0 ? null : string.Join(" ", list.ToArray());
            }
            catch { return null; }
        }

        private void LookupCustom(string ch)
        {
            var path = ReadCustomPath();
            var name = path != null ? Path.GetFileName(path) : "";
            if (path == null)
            {
                SendLookup(ch, name, null, "未配置自定义词库：在程序目录 custom.txt 写入路径，或点「选择…」。");
                return;
            }
            if (!File.Exists(path))
            {
                SendLookup(ch, name, null, "词库文件不存在：" + path);
                return;
            }

            string text;
            try
            {
                byte[] bytes;
                using (var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
                using (var ms = new MemoryStream())
                {
                    fs.CopyTo(ms);
                    bytes = ms.ToArray();
                }
                text = new UTF8Encoding(false, true).GetString(bytes).TrimStart('\uFEFF');
            }
            catch (DecoderFallbackException) { SendLookup(ch, name, null, "词库文件不是有效的 UTF-8"); return; }
            catch (Exception ex) { SendLookup(ch, name, null, "读取失败：" + ex.Message); return; }

            var codes = new System.Collections.Generic.List<string>();
            foreach (var lineRaw in text.Split('\n'))
            {
                var line = lineRaw.TrimEnd('\r');
                if (line.Length == 0 || line[0] == '#') continue;
                var t = line.IndexOf('\t');
                if (t <= 0) continue;
                if (!string.Equals(line.Substring(0, t), ch, StringComparison.Ordinal)) continue;
                var code = line.Substring(t + 1).Split('\t')[0].Trim();
                if (code.Length > 0 && !codes.Contains(code)) codes.Add(code);
            }
            SendLookup(ch, name, codes, null);
        }

        private void PickSettingFile(string which)
        {
            var isBf = which == "bf";
            var current = isBf ? ReadBfPath() : ReadCustomPath();
            using (var dlg = new OpenFileDialog())
            {
                dlg.Title = isBf ? "选择二分表（字 + Tab + 部件）" : "选择自定义音形词库（只读）";
                dlg.Filter = isBf
                    ? "表格/文本 (*.tsv;*.txt)|*.tsv;*.txt|所有文件 (*.*)|*.*"
                    : "词库文件 (*.yaml;*.txt;*.dict)|*.yaml;*.txt;*.dict|所有文件 (*.*)|*.*";
                dlg.CheckFileExists = true;
                try
                {
                    var dir = current != null ? Path.GetDirectoryName(current) : null;
                    if (!string.IsNullOrEmpty(dir) && Directory.Exists(dir)) dlg.InitialDirectory = dir;
                }
                catch { }
                if (dlg.ShowDialog(this) != DialogResult.OK)
                {
                    SendHostJson("{\"cmd\":\"settings.pick\",\"which\":\"" + which + "\",\"ok\":false,\"cancelled\":true}");
                    return;
                }
                var err = isBf ? ValidateBfFile(dlg.FileName) : ValidateCustomFile(dlg.FileName);
                if (err != null)
                {
                    SendHostJson("{\"cmd\":\"settings.pick\",\"which\":\"" + which + "\",\"ok\":false,\"error\":" + JsonStr(err) + "}");
                    return;
                }
                try
                {
                    if (isBf) WriteSetting("bf", dlg.FileName);
                    else WriteCustomPath(dlg.FileName);
                }
                catch (Exception ex)
                {
                    SendHostJson("{\"cmd\":\"settings.pick\",\"which\":\"" + which + "\",\"ok\":false,\"error\":" + JsonStr("保存配置失败：" + ex.Message) + "}");
                    return;
                }
                SendHostJson("{\"cmd\":\"settings.pick\",\"which\":\"" + which + "\",\"ok\":true,\"name\":" + JsonStr(Path.GetFileName(dlg.FileName)) +
                    ",\"path\":" + JsonStr(dlg.FileName) + "}");
            }
        }

        private void PickExportDir()
        {
            var cur = ReadSetting("export");
            using (var dlg = new FolderBrowserDialog())
            {
                dlg.Description = "选择批量导出 TSV 的目录";
                dlg.ShowNewFolderButton = true;
                if (!string.IsNullOrEmpty(cur) && Directory.Exists(cur)) dlg.SelectedPath = cur;
                if (dlg.ShowDialog(this) != DialogResult.OK)
                {
                    SendHostJson("{\"cmd\":\"settings.pick\",\"which\":\"export\",\"ok\":false,\"cancelled\":true}");
                    return;
                }
                try { WriteSetting("export", dlg.SelectedPath); }
                catch (Exception ex)
                {
                    SendHostJson("{\"cmd\":\"settings.pick\",\"which\":\"export\",\"ok\":false,\"error\":" + JsonStr("保存配置失败：" + ex.Message) + "}");
                    return;
                }
                SendHostJson("{\"cmd\":\"settings.pick\",\"which\":\"export\",\"ok\":true,\"path\":" + JsonStr(dlg.SelectedPath) + "}");
            }
        }

        private void LookupBf(string ch)
        {
            var path = ReadBfPath();
            var name = path != null ? Path.GetFileName(path) : "";
            if (path == null)
            {
                SendBf(ch, name, null, "未配置二分表：在「设置」里选择文件");
                return;
            }
            if (!File.Exists(path))
            {
                SendBf(ch, name, null, "二分表不存在：" + path);
                return;
            }

            string text;
            try
            {
                byte[] bytes;
                using (var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
                using (var ms = new MemoryStream())
                {
                    fs.CopyTo(ms);
                    bytes = ms.ToArray();
                }
                text = new UTF8Encoding(false, true).GetString(bytes).TrimStart('\uFEFF');
            }
            catch (DecoderFallbackException) { SendBf(ch, name, null, "二分表不是有效的 UTF-8"); return; }
            catch (Exception ex) { SendBf(ch, name, null, "读取失败：" + ex.Message); return; }

            var parts = new System.Collections.Generic.List<string>();
            foreach (var lineRaw in text.Split('\n'))
            {
                var line = lineRaw.TrimEnd('\r');
                if (line.Length == 0 || line[0] == '#') continue;
                var t = line.IndexOf('\t');
                if (t <= 0) continue;
                if (!string.Equals(line.Substring(0, t), ch, StringComparison.Ordinal)) continue;
                var val = line.Substring(t + 1).Trim();
                if (val.Length == 0) continue;
                foreach (var seg in val.Split(new char[] { ' ', '\t' }, StringSplitOptions.RemoveEmptyEntries)) parts.Add(seg);
                break;
            }
            SendBf(ch, name, parts, null);
        }

        private void SendBf(string ch, string name, System.Collections.Generic.List<string> parts, string error)
        {
            var sb = new StringBuilder();
            sb.Append("{\"cmd\":\"bf.lookup\",\"ch\":").Append(JsonStr(ch))
              .Append(",\"name\":").Append(JsonStr(name))
              .Append(",\"ok\":").Append(error == null ? "true" : "false")
              .Append(",\"error\":").Append(error == null ? "null" : JsonStr(error))
              .Append(",\"parts\":[");
            if (parts != null)
            {
                for (var i = 0; i < parts.Count; i++)
                {
                    if (i > 0) sb.Append(',');
                    sb.Append(JsonStr(parts[i]));
                }
            }
            sb.Append("]}");
            SendHostJson(sb.ToString());
        }

        private void ExportBatch(string tsv)
        {
            var dir = ReadSetting("export");
            if (string.IsNullOrEmpty(dir) || !Directory.Exists(dir))
            {
                using (var dlg = new FolderBrowserDialog())
                {
                    dlg.Description = "选择批量导出 TSV 的目录";
                    dlg.ShowNewFolderButton = true;
                    if (!string.IsNullOrEmpty(dir) && Directory.Exists(dir)) dlg.SelectedPath = dir;
                    if (dlg.ShowDialog(this) != DialogResult.OK)
                    {
                        SendHostJson("{\"cmd\":\"export.result\",\"ok\":false,\"cancelled\":true}");
                        return;
                    }
                    dir = dlg.SelectedPath;
                    try { WriteSetting("export", dir); } catch { }
                }
            }
            var name = "chaizi-batch-" + DateTime.Now.ToString("yyyyMMdd-HHmmss") + ".tsv";
            var full = Path.Combine(dir, name);
            try
            {
                File.WriteAllText(full, tsv, new UTF8Encoding(true));
                SendHostJson("{\"cmd\":\"export.result\",\"ok\":true,\"path\":" + JsonStr(full) + "}");
            }
            catch (Exception ex)
            {
                SendHostJson("{\"cmd\":\"export.result\",\"ok\":false,\"error\":" + JsonStr("写入失败：" + ex.Message) + "}");
            }
        }

        private void PickCustom()
        {
            PickSettingFile("ix");
        }

        private static string ValidateCustomFile(string path)
        {
            byte[] bytes;
            try
            {
                if (new FileInfo(path).Length > 50L * 1024 * 1024) return "文件过大（超过 50MB）";
                using (var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
                using (var ms = new MemoryStream())
                {
                    fs.CopyTo(ms);
                    bytes = ms.ToArray();
                }
            }
            catch (Exception ex) { return "无法读取：" + ex.Message; }

            string text;
            try { text = new UTF8Encoding(false, true).GetString(bytes); }
            catch (DecoderFallbackException) { return "文件不是有效的 UTF-8"; }
            text = text.TrimStart('\uFEFF');

            var lines = text.Replace("\r\n", "\n").Replace('\r', '\n').Split('\n');
            var valid = 0;
            for (var i = 0; i < lines.Length; i++)
            {
                var line = lines[i];
                if (line.Length == 0 || line[0] == '#') continue;
                var t = line.IndexOf('\t');
                if (t <= 0) return "第 " + (i + 1) + " 行不是「字 + 制表符 + 编码」";
                var key = line.Substring(0, t);
                var code = line.Substring(t + 1).Split('\t')[0].Trim();
                if (new System.Globalization.StringInfo(key).LengthInTextElements != 1)
                    return "第 " + (i + 1) + " 行的字不是单个字符";
                if (code.Length == 0 || code.IndexOf(' ') >= 0)
                    return "第 " + (i + 1) + " 行的编码为空或含空格";
                valid++;
            }
            if (valid == 0) return "没有找到任何「字 + 编码」行";
            return null;
        }

        private static string ValidateBfFile(string path)
        {
            byte[] bytes;
            try
            {
                if (new FileInfo(path).Length > 50L * 1024 * 1024) return "文件过大（超过 50MB）";
                using (var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
                using (var ms = new MemoryStream())
                {
                    fs.CopyTo(ms);
                    bytes = ms.ToArray();
                }
            }
            catch (Exception ex) { return "无法读取：" + ex.Message; }

            string text;
            try { text = new UTF8Encoding(false, true).GetString(bytes); }
            catch (DecoderFallbackException) { return "文件不是有效的 UTF-8"; }
            text = text.TrimStart('\uFEFF');

            var lines = text.Replace("\r\n", "\n").Replace('\r', '\n').Split('\n');
            var valid = 0;
            for (var i = 0; i < lines.Length; i++)
            {
                var line = lines[i];
                if (line.Length == 0 || line[0] == '#') continue;
                var t = line.IndexOf('\t');
                if (t <= 0) return "第 " + (i + 1) + " 行不是「字 + 制表符 + 二分」";
                var key = line.Substring(0, t);
                var val = line.Substring(t + 1).Trim();
                if (new System.Globalization.StringInfo(key).LengthInTextElements != 1)
                    return "第 " + (i + 1) + " 行的字不是单个字符";
                if (val.Length == 0) return "第 " + (i + 1) + " 行的二分为空";
                valid++;
            }
            if (valid == 0) return "没有找到任何「字 + 二分」行";
            return null;
        }

        private void FallbackToEdge(Exception ex)
        {
            _fatal = true;
            try
            {
                var page = Path.Combine(_webRoot, "index.html");
                if (!File.Exists(page))
                {
                    MessageBox.Show(this, "缺少 web\\index.html，程序不完整。", "拆字查询");
                    Close();
                    return;
                }
                var url = new Uri(page).AbsoluteUri + "?v=" + DateTime.Now.Ticks.ToString();
                if (_startChar != null) url += "&c=" + Uri.EscapeDataString(_startChar);
                System.Diagnostics.Process.Start("msedge.exe",
                    "--app=\"" + url + "\" --window-size=1120,760");
            }
            catch (Exception inner)
            {
                MessageBox.Show(this,
                    "无法启动内嵌浏览器（WebView2）：\n" + ex.Message +
                    "\n\n降级启动 Edge 也失败：\n" + inner.Message,
                    "拆字查询");
            }
            Close();
        }

        private void OnDragEnter(object sender, DragEventArgs e)
        {
            if (e.Data.GetDataPresent(DataFormats.UnicodeText)) e.Effect = DragDropEffects.Copy;
        }

        private void OnDragDrop(object sender, DragEventArgs e)
        {
            var text = e.Data.GetData(DataFormats.UnicodeText) as string;
            if (string.IsNullOrEmpty(text)) return;
            var ch = FirstChar(text);
            if (ch == null) return;
            if (_view.CoreWebView2 != null)
                _view.CoreWebView2.ExecuteScriptAsync("window.chaiziQuery && window.chaiziQuery(" + JsString(ch) + ");");
        }

        private static string FirstChar(string s)
        {
            if (string.IsNullOrEmpty(s)) return null;
            var si = new System.Globalization.StringInfo(s);
            var t = si.SubstringByTextElements(0, 1);
            return t;
        }

        private static string JsString(string s)
        {
            var sb = new StringBuilder("\"");
            foreach (var c in s)
            {
                if (c == '"' || c == '\\') { sb.Append('\\'); sb.Append(c); }
                else if (c < 0x20) sb.Append("\\u").Append(((int)c).ToString("x4"));
                else sb.Append(c);
            }
            sb.Append("\"");
            return sb.ToString();
        }

        private static string UserDataFolder()
        {
            // 便携优先：缓存放在程序目录，便于整体搬移；目录不可写时回退到用户目录
            try
            {
                var dir = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "userdata");
                Directory.CreateDirectory(dir);
                return dir;
            }
            catch
            {
                var dir2 = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Chaizi", "WebView2");
                Directory.CreateDirectory(dir2);
                return dir2;
            }
        }

        private string SettingsPath()
        {
            return Path.Combine(DataDir(), "window.txt");
        }

        private void LoadBounds()
        {
            try
            {
                var p = SettingsPath();
                if (!File.Exists(p)) return;
                var parts = File.ReadAllLines(p);
                if (parts.Length < 4) return;
                int x, y, w, h;
                if (!int.TryParse(parts[0], out x) || !int.TryParse(parts[1], out y) ||
                    !int.TryParse(parts[2], out w) || !int.TryParse(parts[3], out h)) return;
                if (w < 880 || h < 560) return;
                var r = new Rectangle(x, y, w, h);
                var screen = Screen.FromRectangle(r).WorkingArea;
                if (!screen.IntersectsWith(r)) return;
                if (r.Width > screen.Width) r.Width = screen.Width;
                if (r.Height > screen.Height) r.Height = screen.Height;
                _applyingBounds = true;
                try { Bounds = r; }
                finally { _applyingBounds = false; }
                _expectedSize = r.Size;
                UpdateLogicalSize();
            }
            catch { }
        }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == WM_ENTERSIZEMOVE)
            {
                _inSizeMove = true;
            }
            else if (m.Msg == WM_EXITSIZEMOVE)
            {
                _inSizeMove = false;
                if (WindowState == FormWindowState.Normal)
                {
                    _expectedSize = Size;
                    UpdateLogicalSize();
                }
            }
            else if (m.Msg == WM_SIZE)
            {
                base.WndProc(ref m);
                // 捕捉贴边/键盘调整等非鼠标拖拽的尺寸变化；拖拽过程由 WM_EXITSIZEMOVE 收尾
                if (WindowState == FormWindowState.Normal && !_inSizeMove && !_inDpiChange && !_applyingBounds)
                {
                    _expectedSize = Size;
                    UpdateLogicalSize();
                }
                return;
            }
            else if (m.Msg == WM_WINDOWPOSCHANGING && _sizeApplied && !_inSizeMove && !_inDpiChange && !_applyingBounds && WindowState == FormWindowState.Normal)
            {
                // WebView2 在还原时会以“边框级”的增量把父窗口撑大，这里挡掉这种小幅增长
                var wp = (WINDOWPOS)Marshal.PtrToStructure(m.LParam, typeof(WINDOWPOS));
                if ((wp.flags & SWP_NOSIZE) == 0)
                {
                    int refW = _expectedSize.Width > 0 ? _expectedSize.Width : Width;
                    int refH = _expectedSize.Height > 0 ? _expectedSize.Height : Height;
                    int dw = wp.cx - refW;
                    int dh = wp.cy - refH;
                    if (dw > 0 && dw <= 48 && dh >= 0 && dh <= 48)
                    {
                        wp.cx = refW;
                        wp.cy = refH;
                        Marshal.StructureToPtr(wp, m.LParam, false);
                    }
                }
            }
            else if (m.Msg == WM_DPICHANGED && _sizeApplied)
            {
                ApplyDpiChange(ref m);
                return;
            }
            base.WndProc(ref m);
        }

        /// <summary>
        /// 跨屏 DPI 迁移：始终按「逻辑尺寸 × 新 DPI」重算，而不是在窗口当前物理尺寸上叠加缩放。
        /// 这样无论系统/WebView2 在这条路径上重复发多少次 WM_DPICHANGED，尺寸都不会累积放大。
        /// </summary>
        private void ApplyDpiChange(ref Message m)
        {
            int newDpi = (int)(m.WParam.ToInt64() & 0xFFFF);
            if (newDpi <= 0) newDpi = 96;
            var r = (RECT)Marshal.PtrToStructure(m.LParam, typeof(RECT));
            int sugW = r.Right - r.Left;
            int sugH = r.Bottom - r.Top;

            // 重复/伪消息（DPI 未变）直接交给默认处理，避免重复应用
            if (newDpi == _curDpi)
            {
                base.WndProc(ref m);
                return;
            }

            _inDpiChange = true;
            try
            {
                int minW = (int)Math.Round(880 * newDpi / 96.0);
                int minH = (int)Math.Round(560 * newDpi / 96.0);
                MinimumSize = new Size(minW, minH);

                // 拖拽中：完全沿用 v2.0.0 的行为（直接套用系统建议矩形，不做位置钳制）。
                // 位置由拖拽循环与系统建议共同决定，宿主额外钳制坐标会让鼠标与页面逐渐错位。
                if (_inSizeMove)
                {
                    if (sugW > 0 && sugH > 0)
                    {
                        _curDpi = newDpi;
                        _expectedSize = new Size(sugW, sugH);
                        Program.Log("dpi(drag) " + newDpi + " " + Width + "x" + Height + " -> " + sugW + "x" + sugH +
                            " @" + r.Left + "," + r.Top);
                        _applyingBounds = true;
                        try
                        {
                            SetWindowPos(Handle, IntPtr.Zero, r.Left, r.Top, sugW, sugH,
                                SWP_NOZORDER | SWP_NOACTIVATE);
                        }
                        finally { _applyingBounds = false; }
                    }
                    return;
                }

                int w, h;
                if (_logicalSize.Width > 0 && _logicalSize.Height > 0)
                {
                    w = (int)Math.Round(_logicalSize.Width * newDpi / 96.0);
                    h = (int)Math.Round(_logicalSize.Height * newDpi / 96.0);
                }
                else
                {
                    w = sugW;
                    h = sugH;
                }
                if (w <= 0 || h <= 0) { w = sugW; h = sugH; }

                var wa = WorkAreaFor(r);
                w = Math.Max(minW, Math.Min(w, wa.Width));
                h = Math.Max(minH, Math.Min(h, wa.Height));
                int x = Math.Max(wa.Left, Math.Min(r.Left, wa.Right - w));
                int y = Math.Max(wa.Top, Math.Min(r.Top, wa.Bottom - h));

                Program.Log("dpi " + _curDpi + "->" + newDpi + " window " + Width + "x" + Height +
                    " suggested " + sugW + "x" + sugH + " -> " + w + "x" + h + " @" + x + "," + y);

                _curDpi = newDpi;
                _expectedSize = new Size(w, h);

                // 最大化/最小化时交给系统处理，不按建议矩形改尺寸（否则会把最大化尺寸当成还原尺寸）
                if (WindowState == FormWindowState.Normal)
                {
                    _applyingBounds = true;
                    try
                    {
                        SetWindowPos(Handle, IntPtr.Zero, x, y, w, h, SWP_NOZORDER | SWP_NOACTIVATE);
                    }
                    finally { _applyingBounds = false; }
                }
            }
            finally
            {
                _inDpiChange = false;
            }
        }

        private Rectangle WorkAreaFor(RECT r)
        {
            try
            {
                var rect = new Rectangle(r.Left, r.Top, Math.Max(1, r.Right - r.Left), Math.Max(1, r.Bottom - r.Top));
                return Screen.FromRectangle(rect).WorkingArea;
            }
            catch
            {
                try { return Screen.FromHandle(Handle).WorkingArea; }
                catch { return Screen.PrimaryScreen.WorkingArea; }
            }
        }

        private void OnClosing(object sender, FormClosingEventArgs e)
        {
            try
            {
                if (!_fatal && WindowState == FormWindowState.Normal)
                    File.WriteAllLines(SettingsPath(), new string[] {
                        Bounds.X.ToString(), Bounds.Y.ToString(), Bounds.Width.ToString(), Bounds.Height.ToString() });
            }
            catch { }
        }
    }
}
