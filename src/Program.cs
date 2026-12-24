using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Net;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace SportWire
{
    internal static class Program
    {
        [STAThread]
        private static void Main()
        {
            AppDomain.CurrentDomain.AssemblyResolve += ResolveAssembly;
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            RunApp();
        }

        private static void RunApp()
        {
            Application.Run(new AppForm());
        }

        internal static byte[] ReadRes(string name)
        {
            Assembly asm = Assembly.GetExecutingAssembly();
            using (Stream s = asm.GetManifestResourceStream(name))
            {
                if (s == null) throw new Exception("Не найден ресурс: " + name);
                using (MemoryStream ms = new MemoryStream())
                {
                    s.CopyTo(ms);
                    return ms.ToArray();
                }
            }
        }

        private static Assembly ResolveAssembly(object sender, ResolveEventArgs args)
        {
            string n = new AssemblyName(args.Name).Name;
            if (n == "Microsoft.Web.WebView2.Core") return Assembly.Load(ReadRes("wv2core"));
            if (n == "Microsoft.Web.WebView2.WinForms") return Assembly.Load(ReadRes("wv2forms"));
            return null;
        }
    }

    internal sealed class AppForm : Form
    {
        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern bool SetDllDirectory(string path);

        private readonly WebView2 webView;
        private readonly JavaScriptSerializer json = new JavaScriptSerializer();
        private Stream iconStream;
        private string dataDir;
        private string appDir;
        private string userDir;
        private System.Windows.Forms.Timer mcpTimer;
        private string mcpDir;
        private bool mcpBusy;

        public AppForm()
        {
            string ver = AppVersion();
            Text = "SportWire Studio" + (ver != "" ? " v" + ver : "") + " — схемы электропроводок";
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(1480, 940);
            MinimumSize = new Size(1120, 720);
            BackColor = Color.FromArgb(8, 11, 16);
            TrySetIcon();

            webView = new WebView2();
            webView.Dock = DockStyle.Fill;
            webView.DefaultBackgroundColor = Color.FromArgb(8, 11, 16);
            Controls.Add(webView);

            Load += AppForm_Load;
            Shown += AppForm_Shown;
            FormClosing += AppForm_Closing;
        }

        /* Версия берётся из константы APP_VERSION в app.js — тот же номер, что и тег релиза на GitHub. */
        private static string AppVersion()
        {
            try
            {
                string js = Encoding.UTF8.GetString(Program.ReadRes("app.js"));
                var m = System.Text.RegularExpressions.Regex.Match(js, @"APP_VERSION\s*=\s*'([0-9][0-9A-Za-z.\-+]*)'");
                if (m.Success) return m.Groups[1].Value;
            }
            catch { }
            return "";
        }

        private void TrySetIcon()
        {
            try
            {
                iconStream = new MemoryStream(Program.ReadRes("app.ico"));
                Icon = new Icon(iconStream);
            }
            catch { }
        }

        private void AppForm_Load(object sender, EventArgs e)
        {
            dataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "SportWire");
            appDir = Path.Combine(dataDir, "app");
            userDir = Path.Combine(dataDir, "webview");
            try
            {
                Directory.CreateDirectory(appDir);
                Directory.CreateDirectory(Path.Combine(appDir, "css"));
                Directory.CreateDirectory(Path.Combine(appDir, "js"));
                Directory.CreateDirectory(Path.Combine(dataDir, "bin"));
                Directory.CreateDirectory(userDir);

                WriteRes("app.html", Path.Combine(appDir, "index.html"));
                WriteRes("app.css", Path.Combine(appDir, "css", "app.css"));
                WriteRes("lib.js", Path.Combine(appDir, "js", "lib.js"));
                WriteRes("app.js", Path.Combine(appDir, "js", "app.js"));
                byte[] loader = Program.ReadRes("wv2loader");
                File.WriteAllBytes(Path.Combine(dataDir, "bin", "WebView2Loader.dll"), loader);
                SetDllDirectory(Path.Combine(dataDir, "bin"));

                RestoreWindowBounds();
            }
            catch (Exception ex)
            {
                MessageBox.Show("Не удалось подготовить файлы приложения.\n" + ex.Message, "SportWire Studio",
                    MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }

        private void WriteRes(string res, string path)
        {
            byte[] data = Program.ReadRes(res);
            try
            {
                if (File.Exists(path))
                {
                    /* Сравниваем содержимое целиком, а не только длину: правки того же размера
                       (например, смена номера версии 1.1.0 -> 1.2.0) иначе не попадали бы в UI. */
                    byte[] old = File.ReadAllBytes(path);
                    if (old.Length == data.Length)
                    {
                        bool same = true;
                        for (int i = 0; i < old.Length; i++) { if (old[i] != data[i]) { same = false; break; } }
                        if (same) return;
                    }
                }
            }
            catch { }
            File.WriteAllBytes(path, data);
        }

        private void RestoreWindowBounds()
        {
            try
            {
                string f = Path.Combine(dataDir, "settings.json");
                if (!File.Exists(f)) return;
                Dictionary<string, object> s = json.Deserialize<Dictionary<string, object>>(File.ReadAllText(f));
                int w = Convert.ToInt32(s["w"]), h = Convert.ToInt32(s["h"]);
                int x = Convert.ToInt32(s["x"]), y = Convert.ToInt32(s["y"]);
                if (w > 600 && h > 400)
                {
                    StartPosition = FormStartPosition.Manual;
                    DesktopBounds = new Rectangle(x, y, w, h);
                }
                if (Convert.ToBoolean(s["max"])) WindowState = FormWindowState.Maximized;
            }
            catch { }
        }

        private void AppForm_Closing(object sender, FormClosingEventArgs e)
        {
            try { if (mcpTimer != null) { mcpTimer.Stop(); mcpTimer.Dispose(); mcpTimer = null; } } catch { }
            try
            {
                Rectangle b = RestoreBoundsRect();
                Dictionary<string, object> s = new Dictionary<string, object>();
                s["w"] = b.Width; s["h"] = b.Height; s["x"] = b.X; s["y"] = b.Y;
                s["max"] = WindowState == FormWindowState.Maximized;
                File.WriteAllText(Path.Combine(dataDir, "settings.json"), json.Serialize(s));
            }
            catch { }
        }

        private Rectangle RestoreBoundsRect()
        {
            if (WindowState == FormWindowState.Normal) return Bounds;
            return RestoreBounds;
        }

        private async void AppForm_Shown(object sender, EventArgs e)
        {
            try
            {
                ApplyDarkTitleBar();
                CoreWebView2Environment env = await CoreWebView2Environment.CreateAsync(null, userDir);
                await webView.EnsureCoreWebView2Async(env);
                CoreWebView2 core = webView.CoreWebView2;
                core.Settings.IsStatusBarEnabled = false;
                core.Settings.IsZoomControlEnabled = false;
                core.Settings.AreDevToolsEnabled = false;
                core.Settings.AreBrowserAcceleratorKeysEnabled = false;
                core.Settings.AreDefaultContextMenusEnabled = true;
                core.WebMessageReceived += OnWebMessage;
                core.NewWindowRequested += OnNewWindow;
                core.SetVirtualHostNameToFolderMapping("sportwire.local", appDir, CoreWebView2HostResourceAccessKind.Allow);
                webView.Source = new Uri("https://sportwire.local/index.html");
                StartMcpBridge();
            }
            catch (Exception ex)
            {
                MessageBox.Show("Не удалось запустить интерфейс (WebView2).\n" + ex.Message +
                    "\n\nПроверьте, что установлен компонент Microsoft Edge WebView2 Runtime.",
                    "SportWire Studio", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }

        private void ApplyDarkTitleBar()
        {
            try
            {
                int v = 1;
                IntPtr h = Handle;
                if (DwmSetWindowAttribute(h, 20, ref v, sizeof(int)) != 0)
                    DwmSetWindowAttribute(h, 19, ref v, sizeof(int));
            }
            catch { }
        }

        private void OnNewWindow(object sender, CoreWebView2NewWindowRequestedEventArgs e)
        {
            e.Handled = true;
            try { System.Diagnostics.Process.Start(e.Uri); } catch { }
        }

        /* ---------- MCP-мост: внешний MCP-сервер (tools\sportwire-mcp.js) кладёт запросы
           в %LOCALAPPDATA%\SportWire\mcp\inbox, хост выполняет их в странице через window.__SW_MCP
           и пишет ответ в outbox. Так ИИ-клиент управляет открытым проектом, пока приложение запущено. ---------- */
        private void StartMcpBridge()
        {
            try
            {
                mcpDir = Path.Combine(dataDir, "mcp");
                Directory.CreateDirectory(Path.Combine(mcpDir, "inbox"));
                Directory.CreateDirectory(Path.Combine(mcpDir, "outbox"));
                mcpTimer = new System.Windows.Forms.Timer();
                mcpTimer.Interval = 200;
                mcpTimer.Tick += delegate { McpTick(); };
                mcpTimer.Start();
            }
            catch { }
        }

        private async void McpTick()
        {
            if (mcpBusy || mcpDir == null) return;
            mcpBusy = true;
            try
            {
                string inbox = Path.Combine(mcpDir, "inbox");
                string outbox = Path.Combine(mcpDir, "outbox");
                Directory.CreateDirectory(inbox); Directory.CreateDirectory(outbox);
                string[] files = Directory.GetFiles(inbox, "*.req.json");
                Array.Sort(files, StringComparer.Ordinal);
                int n = 0;
                foreach (string f in files)
                {
                    if (n >= 4) break;
                    n++;
                    string fn = Path.GetFileName(f);
                    string id = fn.Substring(0, fn.Length - ".req.json".Length);
                    string raw = "", inner = "";
                    try { raw = File.ReadAllText(f, Encoding.UTF8); } catch { }
                    try { File.Delete(f); } catch { }
                    if (raw == "") continue;
                    try
                    {
                        Dictionary<string, object> w = json.Deserialize<Dictionary<string, object>>(raw);
                        string reqJson = json.Serialize(w.ContainsKey("request") ? w["request"] : w);
                        string script = "window.__SW_MCP ? window.__SW_MCP(" + json.Serialize(reqJson) + ") : JSON.stringify({jsonrpc:'2.0',id:null,error:{code:-32603,message:'SportWire ещё загружается'}})";
                        string r = await webView.CoreWebView2.ExecuteScriptAsync(script);
                        if (!string.IsNullOrEmpty(r)) { try { inner = json.Deserialize<string>(r); } catch { inner = r; } }
                    }
                    catch (Exception ex) { inner = json.Serialize(new Dictionary<string, object> { { "jsonrpc", "2.0" }, { "id", null }, { "error", new Dictionary<string, object> { { "code", -32603 }, { "message", ex.Message } } } }); }
                    try
                    {
                        string outp = Path.Combine(outbox, id + ".res.json");
                        string tmp = outp + ".tmp";
                        File.WriteAllText(tmp, inner ?? "", new UTF8Encoding(false));
                        if (File.Exists(outp)) File.Delete(outp);
                        File.Move(tmp, outp);
                    }
                    catch { }
                }
                try
                {
                    File.WriteAllText(Path.Combine(mcpDir, "status.json"), json.Serialize(new Dictionary<string, object> {
                        { "alive", true }, { "pid", System.Diagnostics.Process.GetCurrentProcess().Id }, { "updated", DateTime.UtcNow.ToString("o") }, { "queued", files.Length }
                    }), new UTF8Encoding(false));
                }
                catch { }
            }
            catch { }
            finally { mcpBusy = false; }
        }

        private void OnWebMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            string id = "";
            try
            {
                Dictionary<string, object> msg = json.Deserialize<Dictionary<string, object>>(e.WebMessageAsJson);
                id = Convert.ToString(msg["id"]);
                string cmd = Convert.ToString(msg["cmd"]);
                Dictionary<string, object> payload = msg.ContainsKey("payload")
                    ? msg["payload"] as Dictionary<string, object>
                    : new Dictionary<string, object>();
                if (payload == null) payload = new Dictionary<string, object>();

                switch (cmd)
                {
                    case "save": DoSave(id, payload); break;
                    case "open": DoOpen(id); break;
                    case "storeSave": DoStoreSave(id, payload); break;
                    case "storeLoad": DoStoreLoad(id, payload); break;
                    case "httpJson": DoHttpJson(id, payload); break;
                    case "png": DoPng(id, payload); break;
                    case "pdf": DoPdf(id, payload); break;
                    case "print": DoPrint(id); break;
                    default: Reply(id, false, "Неизвестная команда"); break;
                }
            }
            catch (Exception ex)
            {
                Reply(id, false, ex.Message);
            }
        }

        private void Reply(string id, bool ok, object data)
        {
            Dictionary<string, object> resp = new Dictionary<string, object>();
            resp["id"] = id;
            resp["ok"] = ok;
            resp["data"] = data;
            string s = json.Serialize(resp);
            webView.CoreWebView2.PostWebMessageAsJson(s);
        }

        private static string FilterFor(string name)
        {
            string ext = Path.GetExtension(name ?? "").ToLowerInvariant();
            if (ext == ".swproj") return "Проект SportWire (*.swproj)|*.swproj|Все файлы (*.*)|*.*";
            if (ext == ".png") return "Изображение PNG (*.png)|*.png";
            if (ext == ".csv") return "Таблица CSV (*.csv)|*.csv";
            if (ext == ".pdf") return "Документ PDF (*.pdf)|*.pdf";
            return "Все файлы (*.*)|*.*";
        }

        private void DoSave(string id, Dictionary<string, object> payload)
        {
            string name = Convert.ToString(payload.ContainsKey("name") ? payload["name"] : "файл");
            string content = Convert.ToString(payload.ContainsKey("content") ? payload["content"] : "");
            using (SaveFileDialog dlg = new SaveFileDialog())
            {
                dlg.Title = "Сохранить";
                dlg.FileName = name;
                dlg.Filter = FilterFor(name);
                dlg.DefaultExt = Path.GetExtension(name).TrimStart('.');
                dlg.AddExtension = true;
                if (dlg.ShowDialog(this) != DialogResult.OK) { Reply(id, false, "Отменено"); return; }
                File.WriteAllText(dlg.FileName, content, new UTF8Encoding(false));
                Reply(id, true, dlg.FileName);
            }
        }

        private void DoOpen(string id)
        {
            using (OpenFileDialog dlg = new OpenFileDialog())
            {
                dlg.Title = "Открыть проект";
                dlg.Filter = "Проект SportWire (*.swproj)|*.swproj|JSON (*.json)|*.json|Все файлы (*.*)|*.*";
                if (dlg.ShowDialog(this) != DialogResult.OK) { Reply(id, false, "Отменено"); return; }
                string text = File.ReadAllText(dlg.FileName, Encoding.UTF8);
                Dictionary<string, object> data = new Dictionary<string, object>();
                data["path"] = dlg.FileName;
                data["content"] = text;
                Reply(id, true, data);
            }
        }

        private string StorePath(Dictionary<string, object> payload)
        {
            string name = Convert.ToString(payload.ContainsKey("name") ? payload["name"] : "store.json");
            foreach (char c in Path.GetInvalidFileNameChars()) name = name.Replace(c, '_');
            name = name.Replace("..", "_");
            string dir = Path.Combine(dataDir, "store");
            Directory.CreateDirectory(dir);
            return Path.Combine(dir, name);
        }

        private void DoStoreSave(string id, Dictionary<string, object> payload)
        {
            try
            {
                string content = Convert.ToString(payload.ContainsKey("content") ? payload["content"] : "");
                File.WriteAllText(StorePath(payload), content, new UTF8Encoding(false));
                Reply(id, true, "");
            }
            catch (Exception ex) { Reply(id, false, ex.Message); }
        }

        private void DoStoreLoad(string id, Dictionary<string, object> payload)
        {
            try
            {
                string p = StorePath(payload);
                string text = File.Exists(p) ? File.ReadAllText(p, Encoding.UTF8) : "";
                Reply(id, true, text);
            }
            catch (Exception ex) { Reply(id, false, ex.Message); }
        }

        /* v1.18.0: HTTP-запрос из хоста (для ИИ-помощника — обходит CORS WebView) */
        private async void DoHttpJson(string id, Dictionary<string, object> payload)
        {
            try
            {
                string url = Convert.ToString(payload.ContainsKey("url") ? payload["url"] : "");
                string method = Convert.ToString(payload.ContainsKey("method") ? payload["method"] : "POST").ToUpperInvariant();
                string body = Convert.ToString(payload.ContainsKey("body") ? payload["body"] : "");
                int timeout = 120000;
                try { if (payload.ContainsKey("timeoutMs")) timeout = Convert.ToInt32(payload["timeoutMs"]); } catch { }
                if (timeout < 5000) timeout = 5000; if (timeout > 300000) timeout = 300000;
                Uri uri;
                if (!Uri.TryCreate(url, UriKind.Absolute, out uri) || (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps))
                {
                    Reply(id, false, "Некорректный URL: " + url);
                    return;
                }
                /* v1.18.1: .NET Framework по умолчанию предлагает TLS 1.0/1.1 — современные API требуют TLS 1.2+.
                   Включаем TLS 1.2 (и 1.1) явно, иначе ошибка «Не удалось создать защищенный канал SSL/TLS». */
                try { ServicePointManager.SecurityProtocol = (SecurityProtocolType)(3072 | 768); }
                catch { try { ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072; } catch { } }
                try { ServicePointManager.Expect100Continue = false; } catch { }
                Dictionary<string, object> headers = payload.ContainsKey("headers") ? payload["headers"] as Dictionary<string, object> : null;
                Dictionary<string, object> result = await Task.Run(() =>
                {
                    HttpWebRequest req = (HttpWebRequest)WebRequest.Create(uri);
                    req.Method = method;
                    req.Timeout = timeout;
                    req.ReadWriteTimeout = timeout;
                    req.AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate;
                    req.AllowAutoRedirect = true;
                    if (headers != null)
                    {
                        foreach (KeyValuePair<string, object> kv in headers)
                        {
                            string hk = Convert.ToString(kv.Key);
                            string hv = Convert.ToString(kv.Value);
                            if (string.IsNullOrEmpty(hk) || hv == null) continue;
                            if (hk.Equals("Content-Type", StringComparison.OrdinalIgnoreCase)) req.ContentType = hv;
                            else if (hk.Equals("Accept", StringComparison.OrdinalIgnoreCase)) req.Accept = hv;
                            else if (hk.Equals("User-Agent", StringComparison.OrdinalIgnoreCase)) req.UserAgent = hv;
                            else if (hk.Equals("Referer", StringComparison.OrdinalIgnoreCase)) req.Referer = hv;
                            else req.Headers[hk] = hv;
                        }
                    }
                    if (string.IsNullOrEmpty(req.ContentType)) req.ContentType = "application/json";
                    if (method != "GET" && method != "HEAD")
                    {
                        byte[] bytes = Encoding.UTF8.GetBytes(body ?? "");
                        req.ContentLength = bytes.Length;
                        using (Stream rs = req.GetRequestStream()) rs.Write(bytes, 0, bytes.Length);
                    }
                    int status = 0;
                    string text = "";
                    try
                    {
                        using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                        using (Stream st = resp.GetResponseStream())
                        using (StreamReader sr = new StreamReader(st, Encoding.UTF8))
                        {
                            status = (int)resp.StatusCode;
                            text = sr.ReadToEnd();
                        }
                    }
                    catch (WebException wex)
                    {
                        HttpWebResponse er = wex.Response as HttpWebResponse;
                        if (er != null)
                        {
                            status = (int)er.StatusCode;
                            using (Stream st2 = er.GetResponseStream())
                            using (StreamReader sr2 = new StreamReader(st2, Encoding.UTF8))
                            {
                                text = sr2.ReadToEnd();
                            }
                        }
                        else if (wex.Status == WebExceptionStatus.SecureChannelFailure || wex.Status == WebExceptionStatus.TrustFailure)
                        {
                            throw new Exception("Не удалось установить защищённое соединение (SSL/TLS). Проверьте системную дату и время, прокси/VPN и корректность Базового URL (https://…).", wex);
                        }
                        else throw;
                    }
                    Dictionary<string, object> res = new Dictionary<string, object>();
                    res["status"] = status;
                    res["body"] = text;
                    return res;
                });
                Reply(id, true, result);
            }
            catch (Exception ex) { Reply(id, false, ex.Message); }
        }

        private void DoPng(string id, Dictionary<string, object> payload)
        {
            string name = Convert.ToString(payload.ContainsKey("name") ? payload["name"] : "схема.png");
            string dataUrl = Convert.ToString(payload["dataUrl"]);
            int comma = dataUrl.IndexOf(',');
            if (comma < 0) { Reply(id, false, "Некорректные данные изображения"); return; }
            byte[] bytes = Convert.FromBase64String(dataUrl.Substring(comma + 1));
            using (SaveFileDialog dlg = new SaveFileDialog())
            {
                dlg.Title = "Экспорт PNG";
                dlg.FileName = name;
                dlg.Filter = "Изображение PNG (*.png)|*.png";
                dlg.DefaultExt = "png";
                dlg.AddExtension = true;
                if (dlg.ShowDialog(this) != DialogResult.OK) { Reply(id, false, "Отменено"); return; }
                File.WriteAllBytes(dlg.FileName, bytes);
                Reply(id, true, dlg.FileName);
            }
        }

        private async void DoPdf(string id, Dictionary<string, object> payload)
        {
            try
            {
                string name = Convert.ToString(payload.ContainsKey("name") ? payload["name"] : "схема.pdf");
                using (SaveFileDialog dlg = new SaveFileDialog())
                {
                    dlg.Title = "Экспорт PDF";
                    dlg.FileName = name;
                    dlg.Filter = "Документ PDF (*.pdf)|*.pdf";
                    dlg.DefaultExt = "pdf";
                    dlg.AddExtension = true;
                    if (dlg.ShowDialog(this) != DialogResult.OK) { Reply(id, false, "Отменено"); return; }

                    CoreWebView2PrintSettings ps = webView.CoreWebView2.Environment.CreatePrintSettings();
                    ps.ShouldPrintBackgrounds = true;
                    /* формат листа: по умолчанию A4 альбомная; для формы жгута 1:1 клиент передаёт свои мм (A4/A3/A2 без полей) */
                    double pageW = 11.69, pageH = 8.27;
                    double mmW, mmH;
                    if (payload.ContainsKey("pageWmm") && double.TryParse(Convert.ToString(payload["pageWmm"]), System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out mmW) && mmW >= 100) pageW = mmW / 25.4;
                    if (payload.ContainsKey("pageHmm") && double.TryParse(Convert.ToString(payload["pageHmm"]), System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out mmH) && mmH >= 100) pageH = mmH / 25.4;
                    ps.Orientation = pageW >= pageH ? CoreWebView2PrintOrientation.Landscape : CoreWebView2PrintOrientation.Portrait;
                    ps.PageWidth = pageW;
                    ps.PageHeight = pageH;
                    bool formboard = payload.ContainsKey("pageWmm");
                    ps.MarginTop = formboard ? 0 : 0.25;
                    ps.MarginBottom = formboard ? 0 : 0.25;
                    ps.MarginLeft = formboard ? 0 : 0.25;
                    ps.MarginRight = formboard ? 0 : 0.25;
                    bool ok = await webView.CoreWebView2.PrintToPdfAsync(dlg.FileName, ps);
                    if (ok) Reply(id, true, dlg.FileName);
                    else Reply(id, false, "Не удалось создать PDF");
                }
            }
            catch (Exception ex)
            {
                Reply(id, false, ex.Message);
            }
        }

        private void DoPrint(string id)
        {
            try
            {
                Reply(id, true, "");
                webView.CoreWebView2.ShowPrintUI(CoreWebView2PrintDialogKind.Browser);
            }
            catch (Exception ex)
            {
                Reply(id, false, ex.Message);
            }
        }
    }
}
