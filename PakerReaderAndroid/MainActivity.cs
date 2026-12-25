using System.Text.Json.Nodes;
using Android.App;
using Android.Content;
using Android.Content.PM;
using Android.OS;
using Android.Print;
using Android.Provider;
using Android.Speech.Tts;
using Android.Views;
using Android.Webkit;
using Java.Interop;
using AndroidX.Core.Content;
using Uri = Android.Net.Uri;

#if !PLAY_STORE
// Uprawnienie do instalowania pobranej aktualizacji – tylko w wersji z GitHuba.
[assembly: UsesPermission(Android.Manifest.Permission.RequestInstallPackages)]
#endif

namespace PakerReader.Droid;

[IntentFilter(new[] { Intent.ActionMain }, Categories = new[] { Intent.CategoryLeanbackLauncher })] // kafelek na Android TV
[Activity(Label = "@string/app_name", MainLauncher = true, Exported = true, LaunchMode = LaunchMode.SingleTask,
    Theme = "@style/ReaderTheme",
    ConfigurationChanges = ConfigChanges.Orientation | ConfigChanges.ScreenSize | ConfigChanges.ScreenLayout |
                           ConfigChanges.SmallestScreenSize | ConfigChanges.Keyboard | ConfigChanges.KeyboardHidden |
                           ConfigChanges.UiMode | ConfigChanges.Density | ConfigChanges.FontScale)]
// otwieranie PDF z innych aplikacji (menedżer plików, poczta, przeglądarka)
[IntentFilter(new[] { Intent.ActionView }, Categories = new[] { Intent.CategoryDefault, Intent.CategoryBrowsable },
    DataSchemes = new[] { "content", "file" }, DataMimeType = "application/pdf")]
// „Udostępnij” → PDF Reader by Paker
[IntentFilter(new[] { Intent.ActionSend }, Categories = new[] { Intent.CategoryDefault }, DataMimeType = "application/pdf")]
public class MainActivity : Activity
{
    private const string Origin = "https://appassets.androidplatform.net";
    private const int ReqOpen = 1, ReqSave = 2, ReqSaveFile = 3;

    private WebView _web = null!;
    private bool _ready, _dirty;
    private Intent? _pendingIntent;
    private readonly Dictionary<string, MemoryStream> _blobs = new();
    private readonly Dictionary<string, Uri> _docs = new();
    private byte[]? _pendingSave;
    private string _pendingSaveName = "dokument.pdf";
    private byte[]? _pendingFile;
    private string _pendingFileName = "plik";
    private TextToSpeech? _tts;
    private bool _ttsReady;
    private (string text, string lang)? _ttsPending;

    protected override void OnCreate(Bundle? savedInstanceState)
    {
        base.OnCreate(savedInstanceState);
#if DEBUG
        // Instrumentowane testy WebView instalują wyłącznie osobny APK Debug.
        WebView.SetWebContentsDebuggingEnabled(true);
#else
        WebView.SetWebContentsDebuggingEnabled(System.Diagnostics.Debugger.IsAttached);
#endif

        _web = new WebView(this);
        var s = _web.Settings;
        s.JavaScriptEnabled = true;
        s.DomStorageEnabled = true;
        s.AllowFileAccess = false;
        s.AllowContentAccess = false;
        s.BuiltInZoomControls = false;
        s.SetSupportZoom(false);
        s.MediaPlaybackRequiresUserGesture = true;
        // Powiększenie dotyczy interfejsu, nie warstwy tekstowej PDF (współrzędne adnotacji).
        s.TextZoom = 100;
#if PLAY_STORE
        s.UserAgentString += " PakerPlay"; // baner pokazuje tylko programy ze Sklepu
#endif
        _web.SetWebViewClient(new Client(this));
        _web.SetWebChromeClient(new WebChromeClient());
        _web.AddJavascriptInterface(new Bridge(this), "PakerHost");
        // Android 15+ rysuje pod paskami systemowymi – ramka dostaje marginesy, WebView zostaje w środku.
        var frame = new Android.Widget.FrameLayout(this);
        frame.AddView(_web, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MatchParent, ViewGroup.LayoutParams.MatchParent));
        SetContentView(frame);
        SystemUi.ApplyInsets(this, frame);
        SystemUi.HandleBack(this, GoBack);

        _pendingIntent = Intent;
        bool withFile = Intent != null && (Intent.Action == Intent.ActionView || Intent.Action == Intent.ActionSend);
        _web.LoadUrl(Origin + "/web/index.html" + (withFile ? "?open=1" : ""));
    }

    public override void OnConfigurationChanged(Android.Content.Res.Configuration newConfig)
    {
        base.OnConfigurationChanged(newConfig);
        if (_ready) SendUiScale();
    }

    private void SendUiScale() => Send(new JsonObject
    {
        ["event"] = "uiScale",
        ["value"] = (double)(Resources?.Configuration?.FontScale ?? 1f)
    });

    protected override void OnNewIntent(Intent? intent)
    {
        base.OnNewIntent(intent);
        if (intent == null) return;
        if (_ready) HandleIntent(intent); else _pendingIntent = intent;
    }

    /// <summary>Wstecz najpierw zamyka menu i bieżący dokument (z ochroną zapisu), dopiero potem aplikację.</summary>
    private bool GoBack()
    {
        if (!_ready) return false;
        Send(new JsonObject { ["event"] = "menu", ["action"] = "back" });
        return true;
    }

    public override void OnBackPressed()
    {
        if (GoBack()) return;
#pragma warning disable CA1422
        base.OnBackPressed();
#pragma warning restore CA1422
    }

    // ───────── strona ↔ aplikacja ─────────
    private void Send(JsonObject msg)
    {
        string js = "PakerReader.receive(" + System.Text.Json.JsonSerializer.Serialize(msg.ToJsonString()) + ")";
        RunOnUiThread(() => _web.EvaluateJavascript(js, null));
    }

    private void Error(string message) => Send(new JsonObject { ["event"] = "error", ["message"] = message });

    private sealed class Bridge : Java.Lang.Object
    {
        private readonly MainActivity _a;
        public Bridge(MainActivity a) => _a = a;

        [JavascriptInterface]
        [Export("postMessage")]
        public void PostMessage(string message) => _a.RunOnUiThread(() => _a.OnMessage(message));
    }

    private void OnMessage(string raw)
    {
        JsonObject? m;
        try { m = JsonNode.Parse(raw) as JsonObject; } catch { return; }
        if (m == null) return;
        try
        {
            switch ((string?)m["cmd"])
            {
                case "settings": Lang.Set((string?)m["lang"] ?? ""); break;
                case "ready": OnReady((bool?)m["autoUpdate"] ?? true); break;
#if PLAY_STORE
                case "checkUpdate": Send(new JsonObject { ["event"] = "upToDate", ["store"] = true }); break;
                case "updateInstall": case "updateCancel": break;
#else
                case "checkUpdate": _ = Updater.CheckAsync(this, Send, manual: true); break;
                case "updateInstall": _ = Updater.InstallAsync(this, Send); break;
                case "updateCancel": Updater.Cancel(); break;
#endif
                case "blobChunk": AddChunk((string)m["id"]!, (string?)m["data"] ?? ""); break;
                case "open": OpenPicker(); break;
                case "openRecent": OpenUri(Uri.Parse((string)m["path"]!)!, null); break;
                case "removeRecent": Recent.Remove(this, (string)m["path"]!); SendRecent(); break;
                case "save": Save(m); break;
                case "print": Print(m); break;
                case "share": Share(m); break;
                case "dirty": _dirty = (bool?)m["value"] ?? false; break;
                case "link": OpenLink((string)m["url"]!); break;
                case "closeConfirmed": _dirty = false; Finish(); break;
                case "fullscreen": SetImmersive((bool?)m["value"] ?? false); break;
                case "speak": Speak((string?)m["text"] ?? "", (string?)m["lang"] ?? ""); break;
                case "speakStop": _ttsPending = null; _tts?.Stop(); break;
                case "saveFile": SaveFile(m); break;
            }
        }
        catch (Exception ex) { Error(ex.Message); }
    }

    private void OnReady(bool autoUpdate)
    {
        _ready = true;
        SendUiScale();
        Send(new JsonObject
        {
            ["event"] = "info",
            ["platform"] = "android",
            ["version"] = PackageManager?.GetPackageInfo(PackageName!, 0)?.VersionName ?? "",
            ["merge"] = false,
            ["canSetDefault"] = false,
            ["recent"] = RecentJson(),
            ["repo"] = Updater.Repo,
            ["fullscreen"] = true,
            ["tts"] = true,
            ["saveFile"] = true,
#if PLAY_STORE
            ["store"] = true,
#endif
        });
        if (_pendingIntent != null) { HandleIntent(_pendingIntent); _pendingIntent = null; }
#if !PLAY_STORE
        if (autoUpdate) _ = Updater.CheckAsync(this, Send, manual: false);
#endif
    }

    private void HandleIntent(Intent intent)
    {
        Uri? uri = null;
        if (intent.Action == Intent.ActionView) uri = intent.Data;
        else if (intent.Action == Intent.ActionSend)
        {
#pragma warning disable CA1422
            uri = intent.GetParcelableExtra(Intent.ExtraStream) as Uri;
#pragma warning restore CA1422
        }
        if (uri != null) OpenUri(uri, null);
    }

    // ───────── otwieranie ─────────
    private void OpenPicker()
    {
        var i = new Intent(Intent.ActionOpenDocument);
        i.AddCategory(Intent.CategoryOpenable);
        i.SetType("application/pdf");
        StartActivityForResult(i, ReqOpen);
    }

    protected override void OnActivityResult(int requestCode, Result resultCode, Intent? data)
    {
        base.OnActivityResult(requestCode, resultCode, data);
        var uri = data?.Data;
        if (requestCode == ReqOpen && resultCode == Result.Ok && uri != null)
        {
            try { ContentResolver!.TakePersistableUriPermission(uri, ActivityFlags.GrantReadUriPermission | ActivityFlags.GrantWriteUriPermission); }
            catch { try { ContentResolver!.TakePersistableUriPermission(uri, ActivityFlags.GrantReadUriPermission); } catch { } }
            OpenUri(uri, null);
        }
        else if (requestCode == ReqSaveFile)
        {
            if (resultCode == Result.Ok && uri != null && _pendingFile != null)
            {
                try
                {
                    using (var os = ContentResolver!.OpenOutputStream(uri, "wt") ?? throw new IOException(Lang.T("Nie można zapisać pliku")))
                        os.Write(_pendingFile);
                    Send(new JsonObject { ["event"] = "fileSaved", ["name"] = DisplayName(uri) });
                }
                catch (Exception ex) { Error(ex.Message); }
            }
            _pendingFile = null;
        }
        else if (requestCode == ReqSave)
        {
            if (resultCode == Result.Ok && uri != null && _pendingSave != null)
            {
                try { ContentResolver!.TakePersistableUriPermission(uri, ActivityFlags.GrantReadUriPermission | ActivityFlags.GrantWriteUriPermission); } catch { }
                WriteTo(uri, _pendingSave);
            }
            else Send(new JsonObject { ["event"] = "saveCancelled" });
            _pendingSave = null;
        }
    }

    private void OpenUri(Uri uri, string? name)
    {
        name ??= DisplayName(uri);
        string id = Guid.NewGuid().ToString("N");
        _docs[id] = uri;
        Recent.Add(this, uri.ToString()!, name);
        Send(new JsonObject
        {
            ["event"] = "load",
            ["name"] = name,
            ["path"] = uri.ToString(),
            ["url"] = Origin + "/__doc/" + id,
        });
        SendRecent();
    }

    private string DisplayName(Uri uri)
    {
        try
        {
            using var c = ContentResolver!.Query(uri, new[] { IOpenableColumns.DisplayName }, null, null, null);
            if (c != null && c.MoveToFirst())
            {
                string? n = c.GetString(0);
                if (!string.IsNullOrEmpty(n)) return n;
            }
        }
        catch { }
        string last = uri.LastPathSegment ?? "dokument.pdf";
        last = last.Split('/').Last();
        return last.EndsWith(".pdf", StringComparison.OrdinalIgnoreCase) ? last : last + ".pdf";
    }

    private JsonArray RecentJson()
    {
        var arr = new JsonArray();
        foreach (var (path, name) in Recent.List(this))
            arr.Add(new JsonObject { ["name"] = name, ["path"] = path });
        return arr;
    }

    private void SendRecent() => Send(new JsonObject { ["event"] = "recent", ["recent"] = RecentJson() });

    // ───────── zapis ─────────
    private void AddChunk(string id, string data)
    {
        if (!_blobs.TryGetValue(id, out var ms)) _blobs[id] = ms = new MemoryStream();
        if (data.Length > 0) ms.Write(Convert.FromBase64String(data));
    }

    private byte[] TakeBlob(JsonObject m)
    {
        string id = (string?)m["blob"] ?? "";
        if (!_blobs.Remove(id, out var ms)) throw new InvalidOperationException("Brak danych pliku");
        return ms.ToArray();
    }

    private void Save(JsonObject m)
    {
        byte[] data = TakeBlob(m);
        string name = (string?)m["name"] ?? "dokument.pdf";
        string? path = (string?)m["path"];
        bool saveAs = (bool?)m["saveAs"] ?? false;
        if (!saveAs && !string.IsNullOrEmpty(path))
        {
            // nadpisanie oryginału – działa, gdy aplikacja dostała prawo zapisu
            try
            {
                var uri = Uri.Parse(path)!;
                using (var os = ContentResolver!.OpenOutputStream(uri, "wt") ?? throw new IOException())
                    os.Write(data);
                Send(new JsonObject { ["event"] = "saved", ["name"] = name, ["path"] = path });
                return;
            }
            catch { /* brak prawa zapisu – zapytaj, gdzie zapisać kopię */ }
        }
        _pendingSave = data;
        _pendingSaveName = name;
        var i = new Intent(Intent.ActionCreateDocument);
        i.AddCategory(Intent.CategoryOpenable);
        i.SetType("application/pdf");
        i.PutExtra(Intent.ExtraTitle, name);
        StartActivityForResult(i, ReqSave);
    }

    private void WriteTo(Uri uri, byte[] data)
    {
        try
        {
            using (var os = ContentResolver!.OpenOutputStream(uri, "wt") ?? throw new IOException(Lang.T("Nie można zapisać pliku")))
                os.Write(data);
            string name = DisplayName(uri);
            Recent.Add(this, uri.ToString()!, name);
            Send(new JsonObject { ["event"] = "saved", ["name"] = name, ["path"] = uri.ToString() });
            SendRecent();
        }
        catch (Exception ex) { Error(ex.Message); }
    }

    /// <summary>Zapis dowolnego pliku (załącznik z PDF, wycięty obraz) – system pyta, gdzie zapisać.</summary>
    private void SaveFile(JsonObject m)
    {
        _pendingFile = TakeBlob(m);
        _pendingFileName = (string?)m["name"] ?? "plik";
        string ext = Path.GetExtension(_pendingFileName).ToLowerInvariant();
        string mime = ext switch
        {
            ".png" => "image/png",
            ".jpg" or ".jpeg" => "image/jpeg",
            ".pdf" => "application/pdf",
            ".txt" => "text/plain",
            _ => "application/octet-stream",
        };
        var i = new Intent(Intent.ActionCreateDocument);
        i.AddCategory(Intent.CategoryOpenable);
        i.SetType(mime);
        i.PutExtra(Intent.ExtraTitle, _pendingFileName);
        StartActivityForResult(i, ReqSaveFile);
    }

    // ───────── pełny ekran ─────────
    private void SetImmersive(bool on)
    {
        var w = Window;
        if (w == null) return;
        if (Build.VERSION.SdkInt >= BuildVersionCodes.R)
        {
            var c = w.InsetsController;
            if (c == null) return;
            if (on)
            {
                c.SystemBarsBehavior = 2; // BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                c.Hide(WindowInsets.Type.SystemBars());
            }
            else c.Show(WindowInsets.Type.SystemBars());
        }
        else
        {
#pragma warning disable CA1422, CS0618
            w.DecorView.SystemUiVisibility = on
                ? (StatusBarVisibility)(SystemUiFlags.ImmersiveSticky | SystemUiFlags.Fullscreen | SystemUiFlags.HideNavigation |
                                        SystemUiFlags.LayoutFullscreen | SystemUiFlags.LayoutHideNavigation | SystemUiFlags.LayoutStable)
                : (StatusBarVisibility)SystemUiFlags.Visible;
#pragma warning restore CA1422, CS0618
        }
    }

    // ───────── czytanie na głos (syntezator mowy systemu) ─────────
    private void Speak(string text, string lang)
    {
        if (_tts == null)
        {
            _ttsPending = (text, lang);
            _tts = new TextToSpeech(this, new TtsInit(this));
            return;
        }
        if (!_ttsReady) { _ttsPending = (text, lang); return; }
        DoSpeak(text, lang);
    }

    private void OnTtsInit(bool ok)
    {
        RunOnUiThread(() =>
        {
            if (!ok || _tts == null)
            {
                _tts = null;
                Send(new JsonObject { ["event"] = "speakError" });
                return;
            }
            _ttsReady = true;
            _tts.SetOnUtteranceProgressListener(new TtsProgress(this));
            if (_ttsPending is { } p) { _ttsPending = null; DoSpeak(p.text, p.lang); }
        });
    }

    private void DoSpeak(string text, string lang)
    {
        if (_tts == null) return;
        try { if (!string.IsNullOrEmpty(lang)) _tts.SetLanguage(new Java.Util.Locale(lang)); } catch { }
        int max = Math.Max(500, TextToSpeech.MaxSpeechInputLength - 100);
        var parts = new List<string>();
        string rest = text.Trim();
        while (rest.Length > max)
        {
            int cut = rest.LastIndexOfAny(new[] { '.', '!', '?', '\n' }, max - 1);
            if (cut < max / 2) cut = rest.LastIndexOf(' ', max - 1);
            if (cut < 1) cut = max - 1;
            parts.Add(rest[..(cut + 1)]);
            rest = rest[(cut + 1)..].TrimStart();
        }
        if (rest.Length > 0) parts.Add(rest);
        if (parts.Count == 0) { Send(new JsonObject { ["event"] = "speakDone" }); return; }
        for (int i = 0; i < parts.Count; i++)
            _tts.Speak(parts[i], i == 0 ? QueueMode.Flush : QueueMode.Add, null, i == parts.Count - 1 ? "paker-last" : "paker-" + i);
    }

    private sealed class TtsInit : Java.Lang.Object, TextToSpeech.IOnInitListener
    {
        private readonly MainActivity _a;
        public TtsInit(MainActivity a) => _a = a;
        public void OnInit(OperationResult status) => _a.OnTtsInit(status == OperationResult.Success);
    }

    private sealed class TtsProgress : UtteranceProgressListener
    {
        private readonly MainActivity _a;
        public TtsProgress(MainActivity a) => _a = a;
        public override void OnStart(string? utteranceId) { }
        public override void OnDone(string? utteranceId)
        {
            if (utteranceId == "paker-last") _a.Send(new JsonObject { ["event"] = "speakDone" });
        }
#pragma warning disable CS0672, CS0618
        public override void OnError(string? utteranceId) => _a.Send(new JsonObject { ["event"] = "speakError" });
#pragma warning restore CS0672, CS0618
    }

    protected override void OnDestroy()
    {
        try { _tts?.Shutdown(); } catch { }
        _tts = null;
        base.OnDestroy();
    }

    // ───────── druk i udostępnianie ─────────
    private void Print(JsonObject m)
    {
        byte[] data = TakeBlob(m);
        string name = (string?)m["name"] ?? "dokument.pdf";
        var pm = (PrintManager?)GetSystemService(PrintService);
        pm?.Print(name, new PdfPrintAdapter(name, data), null);
    }

    private void Share(JsonObject m)
    {
        byte[] data = TakeBlob(m);
        string name = (string?)m["name"] ?? "dokument.pdf";
        var dir = new Java.IO.File(CacheDir, "share");
        dir.Mkdirs();
        foreach (var old in dir.ListFiles() ?? Array.Empty<Java.IO.File>()) old.Delete();
        var file = new Java.IO.File(dir, name);
        File.WriteAllBytes(file.AbsolutePath, data);
        var uri = FileProvider.GetUriForFile(this, PackageName + ".files", file);
        var i = new Intent(Intent.ActionSend);
        i.SetType("application/pdf");
        i.PutExtra(Intent.ExtraStream, uri);
        i.AddFlags(ActivityFlags.GrantReadUriPermission);
        StartActivity(Intent.CreateChooser(i, name));
    }

    private void OpenLink(string url)
    {
        if (!url.StartsWith("http://") && !url.StartsWith("https://") && !url.StartsWith("mailto:")) return;
        try { StartActivity(new Intent(Intent.ActionView, Uri.Parse(url))); } catch { }
    }

    // ───────── podawanie plików stronie ─────────
    private sealed class Client : WebViewClient
    {
        private readonly MainActivity _a;
        public Client(MainActivity a) => _a = a;

        public override WebResourceResponse? ShouldInterceptRequest(WebView? view, IWebResourceRequest? request)
        {
            var url = request?.Url;
            if (url == null || url.Host != "appassets.androidplatform.net") return null;
            string path = url.Path ?? "/";
            try
            {
                if (path.StartsWith("/__doc/"))
                {
                    if (!_a._docs.TryGetValue(path[7..], out var uri)) return NotFound();
                    var stream = _a.ContentResolver!.OpenInputStream(uri);
                    return new WebResourceResponse("application/pdf", null, stream);
                }
                if (path.StartsWith("/web/"))
                {
                    string asset = Uri.Decode(path[1..])!;
                    if (asset.Contains("..")) return NotFound();
                    var stream = _a.Assets!.Open(asset);
                    return new WebResourceResponse(Mime(asset), Mime(asset).StartsWith("text") || asset.EndsWith(".json") ? "utf-8" : null, stream);
                }
            }
            catch { }
            return NotFound();
        }

        public override bool ShouldOverrideUrlLoading(WebView? view, IWebResourceRequest? request)
        {
            var url = request?.Url?.ToString();
            if (url == null || url.StartsWith(Origin)) return false;
            // instrukcja „Jak to działa” w ramce wewnątrz okna programu
            if (request?.IsForMainFrame == false && url.StartsWith("https://pakersoft.com/")) return false;
            _a.OpenLink(url);
            return true;
        }

        private static WebResourceResponse NotFound() =>
            new("text/plain", "utf-8", 404, "Not Found", null, new MemoryStream(Array.Empty<byte>()));

        private static string Mime(string p) => Path.GetExtension(p).ToLowerInvariant() switch
        {
            ".html" => "text/html",
            ".js" or ".mjs" => "text/javascript",
            ".css" => "text/css",
            ".json" => "application/json",
            ".ftl" => "text/plain",
            ".svg" => "image/svg+xml",
            ".webp" => "image/webp",
            ".png" => "image/png",
            ".wasm" => "application/wasm",
            _ => "application/octet-stream",
        };
    }
}

/// <summary>Drukowanie gotowego pliku PDF przez system Android.</summary>
internal sealed class PdfPrintAdapter : PrintDocumentAdapter
{
    private readonly string _name;
    private readonly byte[] _data;
    public PdfPrintAdapter(string name, byte[] data) { _name = name; _data = data; }

    public override void OnLayout(PrintAttributes? oldAttributes, PrintAttributes? newAttributes, CancellationSignal? cancellationSignal,
        LayoutResultCallback? callback, Bundle? extras)
    {
        if (cancellationSignal?.IsCanceled == true) { callback?.OnLayoutCancelled(); return; }
        var info = new PrintDocumentInfo.Builder(_name).SetContentType(PrintContentType.Document).Build();
        callback?.OnLayoutFinished(info, true);
    }

    public override void OnWrite(PageRange[]? pages, ParcelFileDescriptor? destination, CancellationSignal? cancellationSignal,
        WriteResultCallback? callback)
    {
        try
        {
            using var os = new Java.IO.FileOutputStream(destination!.FileDescriptor);
            os.Write(_data);
            callback?.OnWriteFinished(new[] { PageRange.AllPages! });
        }
        catch (Exception ex) { callback?.OnWriteFailed(ex.Message); }
    }
}

/// <summary>Ostatnio otwierane pliki (adresy content://).</summary>
internal static class Recent
{
    private static ISharedPreferences Prefs(Context c) => c.GetSharedPreferences("recent", FileCreationMode.Private)!;

    public static List<(string path, string name)> List(Context c)
    {
        var raw = Prefs(c).GetString("list", "[]");
        try
        {
            var arr = JsonNode.Parse(raw!) as JsonArray ?? new JsonArray();
            return arr.Select(n => ((string)n!["path"]!, (string)n["name"]!)).Take(12).ToList();
        }
        catch { return new(); }
    }

    public static void Add(Context c, string path, string name)
    {
        var l = List(c);
        l.RemoveAll(x => x.path == path);
        l.Insert(0, (path, name));
        Store(c, l);
    }

    public static void Remove(Context c, string path)
    {
        var l = List(c);
        l.RemoveAll(x => x.path == path);
        Store(c, l);
    }

    private static void Store(Context c, List<(string path, string name)> l)
    {
        var arr = new JsonArray();
        foreach (var (p, n) in l.Take(12)) arr.Add(new JsonObject { ["path"] = p, ["name"] = n });
        Prefs(c).Edit()!.PutString("list", arr.ToJsonString())!.Apply();
    }
}

/// <summary>Aktualizacje z GitHub Releases (plik PDFReader-Android.apk). Wersja ze Sklepu Play aktualizuje się przez Sklep.</summary>
internal static class Updater
{
    private sealed record Release(Version Version, string Notes, string PageUrl, string? ApkUrl, long Size, string? Sha256);
    private static Release? _latest;
    private static CancellationTokenSource? _cts;

    public static string Repo { get; } =
        typeof(Updater).Assembly.GetCustomAttributes(typeof(System.Reflection.AssemblyMetadataAttribute), false)
            .OfType<System.Reflection.AssemblyMetadataAttribute>().FirstOrDefault(a => a.Key == "UpdateRepo")?.Value
        ?? "jkusa87-art/PDF-Reader-by-Paker";

    public static string Current(Context c)
    {
        try { return c.PackageManager?.GetPackageInfo(c.PackageName!, 0)?.VersionName ?? "0.0.0"; } catch { return "0.0.0"; }
    }

    private static Version Parse(string s) =>
        Version.TryParse(s.Trim().TrimStart('v', 'V').Split('-', '+')[0], out var v) ? new Version(v.Major, v.Minor, Math.Max(0, v.Build)) : new Version(0, 0, 0);

    public static bool FromPlayStore(Context c)
    {
        try
        {
            string? installer = Build.VERSION.SdkInt >= BuildVersionCodes.R
                ? c.PackageManager!.GetInstallSourceInfo(c.PackageName!).InstallingPackageName
#pragma warning disable CA1422
                : c.PackageManager!.GetInstallerPackageName(c.PackageName!);
#pragma warning restore CA1422
            return installer == "com.android.vending";
        }
        catch { return false; }
    }

    private static HttpClient Client(Context c, TimeSpan timeout)
    {
        var h = new HttpClient { Timeout = timeout };
        h.DefaultRequestHeaders.UserAgent.ParseAdd("PakerReader-Android/" + Current(c));
        return h;
    }

    private static async Task<Release?> GetLatest(Context c)
    {
        using var http = Client(c, TimeSpan.FromSeconds(20));
        http.DefaultRequestHeaders.Accept.ParseAdd("application/vnd.github+json");
        using var resp = await http.GetAsync($"https://api.github.com/repos/{Repo}/releases/latest");
        if (!resp.IsSuccessStatusCode) return null;
        var root = JsonNode.Parse(await resp.Content.ReadAsStringAsync())!;
        string? url = null, sha = null; long size = 0;
        var assets = root["assets"]?.AsArray() ?? new JsonArray();
        var apk = assets.FirstOrDefault(a => (string?)a?["name"] == "PDFReader-Android.apk")
                  ?? assets.FirstOrDefault(a => ((string?)a?["name"] ?? "").EndsWith(".apk"));
        if (apk != null)
        {
            url = (string?)apk["browser_download_url"];
            size = (long?)apk["size"] ?? 0;
            string? d = (string?)apk["digest"];
            if (d != null && d.StartsWith("sha256:")) sha = d[7..];
        }
        return new Release(Parse((string?)root["tag_name"] ?? ""), (string?)root["body"] ?? "",
            (string?)root["html_url"] ?? $"https://github.com/{Repo}/releases/latest", url, size, sha);
    }

    public static async Task CheckAsync(Context c, Action<JsonObject> send, bool manual)
    {
        try
        {
            if (FromPlayStore(c)) { if (manual) send(new JsonObject { ["event"] = "upToDate", ["version"] = Current(c), ["store"] = true }); return; }
            var prefs = c.GetSharedPreferences("update", FileCreationMode.Private)!;
            long now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
            if (!manual && now - prefs.GetLong("last", 0) < 20 * 3600) return;
            var r = await GetLatest(c);
            prefs.Edit()!.PutLong("last", now)!.Apply();
            if (r == null) { if (manual) send(new JsonObject { ["event"] = "updateFailed" }); return; }
            _latest = r;
            if (r.Version <= Parse(Current(c)))
            {
                if (manual) send(new JsonObject { ["event"] = "upToDate", ["version"] = Current(c) });
                return;
            }
            var notes = string.Join("\n", r.Notes.Replace("\r", "").Split('\n')
                .Where(l => !l.StartsWith("|") && !l.StartsWith("## Szybkie") && !l.Contains("Assets"))).Trim();
            send(new JsonObject
            {
                ["event"] = "update", ["version"] = r.Version.ToString(3), ["current"] = Current(c),
                ["notes"] = notes.Length > 1200 ? notes[..1200] + "…" : notes,
                ["url"] = r.PageUrl, ["canInstall"] = r.ApkUrl != null, ["manual"] = manual,
            });
        }
        catch { if (manual) send(new JsonObject { ["event"] = "updateFailed" }); }
    }

    public static void Cancel() => _cts?.Cancel();

    public static async Task InstallAsync(Activity a, Action<JsonObject> send)
    {
        var r = _latest;
        if (r?.ApkUrl == null) return;
        // Android 8+: użytkownik musi raz pozwolić aplikacji instalować aktualizacje
        if (!a.PackageManager!.CanRequestPackageInstalls())
        {
            send(new JsonObject { ["event"] = "updateNeedsPermission" });
            a.StartActivity(new Intent(Settings.ActionManageUnknownAppSources, Uri.Parse("package:" + a.PackageName)));
            return;
        }
        _cts = new CancellationTokenSource();
        try
        {
            var dir = new Java.IO.File(a.CacheDir, "update");
            dir.Mkdirs();
            var file = new Java.IO.File(dir, "PDFReader.apk");
            await Task.Run(async () =>
            {
                using var http = Client(a, TimeSpan.FromMinutes(30));
                using var resp = await http.GetAsync(r.ApkUrl, HttpCompletionOption.ResponseHeadersRead, _cts.Token);
                resp.EnsureSuccessStatusCode();
                long total = resp.Content.Headers.ContentLength ?? r.Size;
                await using var src = await resp.Content.ReadAsStreamAsync(_cts.Token);
                await using var dst = File.Create(file.AbsolutePath);
                var buf = new byte[1 << 16];
                long done = 0; int n, last = -1;
                while ((n = await src.ReadAsync(buf, _cts.Token)) > 0)
                {
                    await dst.WriteAsync(buf.AsMemory(0, n), _cts.Token);
                    done += n;
                    int pct = total > 0 ? (int)(done * 100 / total) : 0;
                    if (pct != last) { last = pct; send(new JsonObject { ["event"] = "updateProgress", ["percent"] = pct }); }
                }
            });
            if (r.Sha256 != null)
            {
                await using var fs = File.OpenRead(file.AbsolutePath);
                if (!Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(fs)).Equals(r.Sha256, StringComparison.OrdinalIgnoreCase))
                    throw new IOException(Lang.T("Suma kontrolna się nie zgadza – plik jest uszkodzony."));
            }
            send(new JsonObject { ["event"] = "updateHandedOff" });
            var uri = FileProvider.GetUriForFile(a, a.PackageName + ".files", file);
            var install = new Intent(Intent.ActionView);
            install.SetDataAndType(uri, "application/vnd.android.package-archive");
            install.AddFlags(ActivityFlags.GrantReadUriPermission | ActivityFlags.NewTask);
            a.StartActivity(install);
        }
        catch (System.OperationCanceledException) { send(new JsonObject { ["event"] = "updateCancelled" }); }
        catch (Exception ex) { send(new JsonObject { ["event"] = "updateError", ["message"] = ex.Message }); }
    }
}
