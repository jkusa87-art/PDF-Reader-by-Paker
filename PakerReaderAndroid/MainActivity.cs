using System.Text.Json.Nodes;
using Android.App;
using Android.Content;
using Android.Content.PM;
using Android.OS;
using Android.Print;
using Android.Provider;
using Android.Views;
using Android.Webkit;
using Java.Interop;
using AndroidX.Core.Content;
using Uri = Android.Net.Uri;

namespace PakerReader.Droid;

[Activity(Label = "PDF Reader by Paker", MainLauncher = true, Exported = true, LaunchMode = LaunchMode.SingleTask,
    Theme = "@style/ReaderTheme",
    ConfigurationChanges = ConfigChanges.Orientation | ConfigChanges.ScreenSize | ConfigChanges.ScreenLayout |
                           ConfigChanges.SmallestScreenSize | ConfigChanges.Keyboard | ConfigChanges.KeyboardHidden |
                           ConfigChanges.UiMode | ConfigChanges.Density)]
// otwieranie PDF z innych aplikacji (menedżer plików, poczta, przeglądarka)
[IntentFilter(new[] { Intent.ActionView }, Categories = new[] { Intent.CategoryDefault, Intent.CategoryBrowsable },
    DataSchemes = new[] { "content", "file" }, DataMimeType = "application/pdf")]
// „Udostępnij” → PDF Reader by Paker
[IntentFilter(new[] { Intent.ActionSend }, Categories = new[] { Intent.CategoryDefault }, DataMimeType = "application/pdf")]
public class MainActivity : Activity
{
    private const string Origin = "https://appassets.androidplatform.net";
    private const int ReqOpen = 1, ReqSave = 2;

    private WebView _web = null!;
    private bool _ready, _dirty;
    private Intent? _pendingIntent;
    private readonly Dictionary<string, MemoryStream> _blobs = new();
    private readonly Dictionary<string, Uri> _docs = new();
    private byte[]? _pendingSave;
    private string _pendingSaveName = "dokument.pdf";

    protected override void OnCreate(Bundle? savedInstanceState)
    {
        base.OnCreate(savedInstanceState);
        WebView.SetWebContentsDebuggingEnabled(System.Diagnostics.Debugger.IsAttached);

        _web = new WebView(this);
        var s = _web.Settings;
        s.JavaScriptEnabled = true;
        s.DomStorageEnabled = true;
        s.AllowFileAccess = false;
        s.AllowContentAccess = false;
        s.BuiltInZoomControls = false;
        s.SetSupportZoom(false);
        s.MediaPlaybackRequiresUserGesture = true;
        s.TextZoom = 100;
        _web.SetWebViewClient(new Client(this));
        _web.SetWebChromeClient(new WebChromeClient());
        _web.AddJavascriptInterface(new Bridge(this), "PakerHost");
        SetContentView(_web);

        _pendingIntent = Intent;
        _web.LoadUrl(Origin + "/web/index.html");
    }

    protected override void OnNewIntent(Intent? intent)
    {
        base.OnNewIntent(intent);
        if (intent == null) return;
        if (_ready) HandleIntent(intent); else _pendingIntent = intent;
    }

    public override void OnBackPressed()
    {
        if (_dirty) { Send(new JsonObject { ["event"] = "requestClose" }); return; }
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
                case "ready": OnReady(); break;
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
            }
        }
        catch (Exception ex) { Error(ex.Message); }
    }

    private void OnReady()
    {
        _ready = true;
        Send(new JsonObject
        {
            ["event"] = "info",
            ["platform"] = "android",
            ["version"] = PackageManager?.GetPackageInfo(PackageName!, 0)?.VersionName ?? "",
            ["merge"] = false,
            ["canSetDefault"] = false,
            ["recent"] = RecentJson(),
        });
        if (_pendingIntent != null) { HandleIntent(_pendingIntent); _pendingIntent = null; }
        _ = Updater.CheckAsync(this, Send);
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
            using (var os = ContentResolver!.OpenOutputStream(uri, "wt") ?? throw new IOException("Nie można zapisać pliku"))
                os.Write(data);
            string name = DisplayName(uri);
            Recent.Add(this, uri.ToString()!, name);
            Send(new JsonObject { ["event"] = "saved", ["name"] = name, ["path"] = uri.ToString() });
            SendRecent();
        }
        catch (Exception ex) { Error(ex.Message); }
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

/// <summary>Sprawdza na GitHubie nową wersję (raz na dobę) – tylko dla wersji z GitHuba.</summary>
internal static class Updater
{
    public static async Task CheckAsync(Context c, Action<JsonObject> notify)
    {
        try
        {
            var prefs = c.GetSharedPreferences("update", FileCreationMode.Private)!;
            long last = prefs.GetLong("last", 0);
            long now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
            if (now - last < 86400) return;
            prefs.Edit()!.PutLong("last", now)!.Apply();
            // wersja ze Sklepu Play aktualizuje się przez Sklep
            string? installer = null;
            try
            {
                installer = Build.VERSION.SdkInt >= BuildVersionCodes.R
                    ? c.PackageManager!.GetInstallSourceInfo(c.PackageName!).InstallingPackageName
#pragma warning disable CA1422
                    : c.PackageManager!.GetInstallerPackageName(c.PackageName!);
#pragma warning restore CA1422
            }
            catch { }
            if (installer == "com.android.vending") return;

            string repo = typeof(Updater).Assembly.GetCustomAttributes(typeof(System.Reflection.AssemblyMetadataAttribute), false)
                .OfType<System.Reflection.AssemblyMetadataAttribute>().FirstOrDefault(a => a.Key == "UpdateRepo")?.Value
                ?? "jkusa87-art/PDF-Reader-by-Paker";
            using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(15) };
            http.DefaultRequestHeaders.UserAgent.ParseAdd("PakerReader-Android");
            var json = JsonNode.Parse(await http.GetStringAsync($"https://api.github.com/repos/{repo}/releases/latest"));
            string tag = ((string?)json?["tag_name"] ?? "").TrimStart('v');
            string cur = c.PackageManager?.GetPackageInfo(c.PackageName!, 0)?.VersionName ?? "0";
            if (Version.TryParse(tag, out var latest) && Version.TryParse(cur, out var mine) && latest > mine)
                notify(new JsonObject
                {
                    ["event"] = "update",
                    ["version"] = tag,
                    ["url"] = $"https://github.com/{repo}/releases/latest/download/PDFReader-Android.apk",
                });
        }
        catch { }
    }
}
