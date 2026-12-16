using System.Drawing;
using System.Reflection;
using System.Text.Json;
using System.Text.Json.Nodes;
using Photino.NET;

namespace PakerReader;

internal static class Program
{
    [STAThread]
    private static void Main(string[] args)
    {
        // polecenia instalatora / pakietów
        // (w wersji ze Sklepu skojarzenie z PDF zapewnia manifest pakietu – nic nie zapisujemy w rejestrze)
        if (args.Length > 0 && args[0] == "--register") { if (!AppEnv.IsPackaged) Platform.RegisterFileType(); return; }
        if (args.Length > 0 && args[0] == "--unregister") { if (!AppEnv.IsPackaged) Platform.UnregisterFileType(); return; }

        string? file = args.FirstOrDefault(a => !a.StartsWith("--"));
        if (file != null)
        {
            if (file.StartsWith("file://", StringComparison.OrdinalIgnoreCase)) file = new Uri(file).LocalPath;
            file = Path.GetFullPath(file);
        }
        new ReaderWindow(file).Run();
    }
}

/// <summary>Okno programu: Photino + wspólny interfejs z folderu web.</summary>
internal sealed class ReaderWindow
{
    private readonly PhotinoWindow _win;
    private readonly LocalServer _server;
    private readonly Dictionary<string, MemoryStream> _blobs = new();
    private string? _startFile;
    private bool _dirty;
    private bool _closeConfirmed;

    public static string Version =>
        typeof(Program).Assembly.GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion.Split('+')[0] ?? "0.0.0";

    public ReaderWindow(string? startFile)
    {
        _startFile = startFile;
        _server = new LocalServer(Path.Combine(AppContext.BaseDirectory, "web"));
        var size = AppSettings.WindowSize;

        _win = new PhotinoWindow()
            .SetLogVerbosity(Environment.GetEnvironmentVariable("PAKER_DEVTOOLS") == "1" ? 2 : 0)
            .SetTitle("PDF Reader by Paker")
            .SetUseOsDefaultSize(false)
            .SetSize(new Size(size.w, size.h))
            .SetMinSize(420, 360)
            .Center()
            .SetMaximized(size.max)
            .SetContextMenuEnabled(false)
            .SetDevToolsEnabled(Environment.GetEnvironmentVariable("PAKER_DEVTOOLS") == "1")
            .SetTemporaryFilesPath(AppSettings.WebDataDir)
            .SetIconFile(Path.Combine(AppContext.BaseDirectory, OperatingSystem.IsWindows() ? "pakerreader.ico" : "pakerreader.png"))
            .RegisterWebMessageReceivedHandler((_, msg) => OnMessage(msg))
            .RegisterWindowClosingHandler((_, _) => OnClosing());
    }

    public void Run()
    {
        _win.Load(_server.BaseUrl + "index.html");
        _win.WaitForClose();
        _server.Dispose();
    }

    private bool OnClosing()
    {
        try
        {
            var s = _win.Size;
            AppSettings.SaveWindow(s.Width, s.Height, _win.Maximized);
        }
        catch { }
        if (_dirty && !_closeConfirmed)
        {
            Send(new JsonObject { ["event"] = "requestClose" });
            return true; // nie zamykaj – strona zapyta o zapis
        }
        return false;
    }

    private void Send(JsonObject msg) => _win.SendWebMessage(msg.ToJsonString());

    private void Error(string message) => Send(new JsonObject { ["event"] = "error", ["message"] = message });

    private void OnMessage(string raw)
    {
        JsonObject? m;
        try { m = JsonNode.Parse(raw) as JsonObject; } catch { return; }
        if (m == null) return;
        string cmd = (string?)m["cmd"] ?? "";
        try
        {
            switch (cmd)
            {
                case "settings": Lang.Set((string?)m["lang"] ?? ""); break;
                case "ready": OnReady((bool?)m["autoUpdate"] ?? true); break;
                case "checkUpdate": _ = Updater.CheckAsync(Send, manual: true); break;
                case "updateInstall": _ = InstallUpdate(); break;
                case "updateCancel": Updater.Cancel(); break;
                case "blobChunk": AddChunk((string)m["id"]!, (string?)m["data"] ?? ""); break;
                case "open": _ = OpenDialog(); break;
                case "openRecent": Open((string)m["path"]!); break;
                case "removeRecent": Recent.Remove((string)m["path"]!); SendRecent(); break;
                case "save": _ = Save(m); break;
                case "merge": Merge(m); break;
                case "title": _win.SetTitle((string?)m["title"] ?? "PDF Reader by Paker"); break;
                case "dirty": _dirty = (bool?)m["value"] ?? false; break;
                case "link": Platform.OpenUrl((string)m["url"]!); break;
                case "setDefault": Platform.OpenDefaultAppsSettings(); break;
                case "closeConfirmed": _closeConfirmed = true; _win.Close(); break;
            }
        }
        catch (Exception ex)
        {
            Error(ex.Message);
        }
    }

    private async Task InstallUpdate()
    {
        if (await Updater.InstallAsync(Send))
        {
            _closeConfirmed = true;
            _win.Close();
        }
    }

    private void OnReady(bool autoUpdate)
    {
        Send(new JsonObject
        {
            ["event"] = "info",
            ["platform"] = OperatingSystem.IsWindows() ? "windows" : "linux",
            ["version"] = Version,
            ["merge"] = Platform.PrintToPdfPath() != null,
            ["canSetDefault"] = true,
            ["recent"] = RecentJson(),
            ["repo"] = Updater.Repo,
            // wersję z Microsoft Store aktualizuje Sklep – bez własnego aktualizatora
            ["store"] = AppEnv.IsPackaged,
        });
        if (_startFile != null)
        {
            Open(_startFile);
            _startFile = null;
        }
        if (autoUpdate && !AppEnv.IsPackaged) _ = Updater.CheckAsync(Send, manual: false);
    }

    private JsonArray RecentJson()
    {
        var arr = new JsonArray();
        foreach (var p in Recent.List())
            arr.Add(new JsonObject { ["name"] = Path.GetFileName(p), ["path"] = p });
        return arr;
    }

    private void SendRecent() => Send(new JsonObject { ["event"] = "recent", ["recent"] = RecentJson() });

    private void Open(string path)
    {
        if (!File.Exists(path))
        {
            Recent.Remove(path);
            SendRecent();
            Error(Path.GetFileName(path) + ": nie znaleziono pliku / file not found");
            return;
        }
        Recent.Add(path);
        Send(new JsonObject
        {
            ["event"] = "load",
            ["name"] = Path.GetFileName(path),
            ["path"] = path,
            ["url"] = _server.RegisterDocument(path),
        });
        SendRecent();
    }

    private async Task OpenDialog()
    {
        string dir = AppSettings.LastFolder;
        var files = await _win.ShowOpenFileAsync(Lang.T("Otwórz plik PDF"), dir, false,
            new[] { (Lang.T("Pliki PDF"), new[] { "*.pdf" }), (Lang.T("Wszystkie pliki"), new[] { "*.*" }) });
        var f = files?.FirstOrDefault();
        if (string.IsNullOrEmpty(f)) return;
        AppSettings.LastFolder = Path.GetDirectoryName(f) ?? dir;
        _win.Invoke(() => Open(f));
    }

    private void AddChunk(string id, string data)
    {
        if (!_blobs.TryGetValue(id, out var ms)) _blobs[id] = ms = new MemoryStream();
        if (data.Length > 0)
        {
            var bytes = Convert.FromBase64String(data);
            ms.Write(bytes);
        }
    }

    private byte[] TakeBlob(JsonObject m)
    {
        string id = (string?)m["blob"] ?? "";
        if (!_blobs.Remove(id, out var ms)) throw new InvalidOperationException("Brak danych pliku");
        return ms.ToArray();
    }

    private async Task Save(JsonObject m)
    {
        byte[] data = TakeBlob(m);
        string name = (string?)m["name"] ?? "dokument.pdf";
        string? path = (string?)m["path"];
        bool saveAs = (bool?)m["saveAs"] ?? false;
        if (saveAs || string.IsNullOrEmpty(path))
        {
            string dir = !string.IsNullOrEmpty(path) ? Path.GetDirectoryName(path)! : AppSettings.LastFolder;
            string suggested = Path.Combine(dir, name);
            path = await _win.ShowSaveFileAsync(Lang.T("Zapisz plik PDF"), suggested,
                new[] { (Lang.T("Pliki PDF"), new[] { "*.pdf" }) });
            if (string.IsNullOrEmpty(path))
            {
                _win.Invoke(() => Send(new JsonObject { ["event"] = "saveCancelled" }));
                return;
            }
            if (!path.EndsWith(".pdf", StringComparison.OrdinalIgnoreCase)) path += ".pdf";
        }
        string final = path;
        try
        {
            // zapis przez plik tymczasowy – przy błędzie oryginał zostaje nietknięty
            string tmp = final + ".paker-tmp";
            await File.WriteAllBytesAsync(tmp, data);
            File.Move(tmp, final, overwrite: true);
            AppSettings.LastFolder = Path.GetDirectoryName(final) ?? AppSettings.LastFolder;
            Recent.Add(final);
            _win.Invoke(() =>
            {
                Send(new JsonObject { ["event"] = "saved", ["name"] = Path.GetFileName(final), ["path"] = final });
                SendRecent();
            });
        }
        catch (Exception ex)
        {
            try { File.Delete(final + ".paker-tmp"); } catch { }
            _win.Invoke(() => Error(ex.Message));
        }
    }

    private void Merge(JsonObject m)
    {
        string? exe = Platform.PrintToPdfPath();
        if (exe == null) return;
        string? path = (string?)m["path"];
        if (m["blob"] != null)
        {
            // dokument z niezapisanymi zmianami – przekaż kopię z folderu tymczasowego
            string dir = Path.Combine(Path.GetTempPath(), "PakerReader");
            Directory.CreateDirectory(dir);
            path = Path.Combine(dir, Path.GetFileName((string?)m["name"] ?? "dokument.pdf"));
            File.WriteAllBytes(path, TakeBlob(m));
        }
        if (path != null) Platform.Start(exe, path);
    }
}
