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
        // drugi plik otwierany dwuklikiem trafia jako nowa karta do już otwartego okna
        if (file != null && SingleInstance.TrySend(file)) return;
        // Windows 10 bez składnika WebView2: najpierw go doinstaluj (inaczej okno znika zaraz po otwarciu)
        if (OperatingSystem.IsWindows() && !WebViewRuntime.Ensure()) return;
        PakerFolder.Init("Czytnik PDF", "PDF Reader", k => AppSettings.GetString(k, ""), AppSettings.SetString);
        var win = new ReaderWindow(file);
        SingleInstance.Listen(win.OpenFromOtherInstance);
        win.Run();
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
    private bool _ready;
    private readonly List<string> _queued = new();

    public static string Version =>
        typeof(Program).Assembly.GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion.Split('+')[0] ?? "0.0.0";

    public ReaderWindow(string? startFile)
    {
        _startFile = startFile;
        _server = new LocalServer(Path.Combine(AppContext.BaseDirectory, "web"), _prefs);
        var size = AppSettings.WindowSize;

        _win = new PhotinoWindow()
            .SetLogVerbosity(Environment.GetEnvironmentVariable("PAKER_DEVTOOLS") == "1" ? 2 : 0)
            .SetTitle("PDF Reader by Paker")
            .SetUseOsDefaultSize(false)
            .SetSize(new Size(size.w, size.h))
            .SetMinSize(420, 360)
            .Center()
            .SetMaximized(size.max)
            .SetContextMenuEnabled(true)
            .SetDevToolsEnabled(Environment.GetEnvironmentVariable("PAKER_DEVTOOLS") == "1")
            .SetTemporaryFilesPath(AppSettings.WebDataDir)
            .SetIconFile(Path.Combine(AppContext.BaseDirectory, OperatingSystem.IsWindows() ? "pakerreader.ico" : "pakerreader.png"))
            .RegisterWebMessageReceivedHandler((_, msg) => OnMessage(msg))
            .RegisterWindowClosingHandler((_, _) => OnClosing());
    }

    public void Run()
    {
        _win.Load(_server.BaseUrl + "index.html" + (_startFile != null ? "?open=1" : ""));
        _win.WaitForClose();
        Wznowienie.Stop();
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

    private readonly WebPrefs _prefs = new(Path.Combine(AppSettings.Dir, "interface.json"));
    private readonly RecoveryFiles _recovery = new(Path.Combine(AppSettings.Dir, "Recovery"));

    private void RecoveryMessage(JsonObject m, string cmd)
    {
        string request = (string?)m["request"] ?? "";
        var response = new JsonObject { ["event"] = "recoveryResult", ["request"] = request };
        try
        {
            string id = (string?)m["id"] ?? "";
            switch (cmd)
            {
                case "recoveryEnabled": response["enabled"] = _recovery.Enabled; break;
                case "recoverySetEnabled": response["enabled"] = _recovery.SetEnabled((bool?)m["value"] ?? false); break;
                case "recoveryList": response["records"] = _recovery.List(); break;
                case "recoveryPut": response["record"] = _recovery.Put(id, (string?)m["name"] ?? "", TakeBlob(m)); break;
                case "recoveryRemove": _recovery.Remove(id); break;
                case "recoveryGet":
                    var (meta, bytes) = _recovery.Get(id);
                    response["record"] = meta;
                    const int chunk = 512 * 1024;
                    for (int off = 0; off < bytes.Length; off += chunk)
                        Send(new JsonObject { ["event"] = "recoveryChunk", ["request"] = request,
                            ["data"] = Convert.ToBase64String(bytes, off, Math.Min(chunk, bytes.Length - off)) });
                    break;
                default: throw new IOException("recoveryUnavailable");
            }
        }
        catch (Exception ex)
        {
            response["error"] = ex.Message is "recoveryInvalid" or "recoveryTooLarge" or "recoveryFull" ? ex.Message : "recoveryUnavailable";
        }
        Send(response);
    }

    // ───────── aktualizacja otwartego programu (Wznowienie.cs) ─────────
    private TaskCompletionSource<bool>? _saving;
    private string? _savedDir;
    private readonly List<(string dir, JsonArray docs)> _restoring = new();

    private Task<bool> SaveWork()
    {
        var done = _saving = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        _win.Invoke(() => Send(new JsonObject { ["event"] = "wznowZapisz" }));
        return done.Task;
    }

    private void WorkState(JsonObject m)
    {
        var done = _saving; _saving = null;
        try
        {
            if (m["state"] is not JsonObject state) { done?.TrySetResult(false); return; }
            if (done == null) return; // odpowiedź po czasie
            if (state["docs"]!.AsArray().Count > 0)
                _savedDir = Wznowienie.Write(state.DeepClone().AsObject(), id => TakeBlob(new JsonObject { ["blob"] = id }));
            done.TrySetResult(true);
        }
        catch { done?.TrySetResult(false); }
    }

    private void CloseForUpdate()
    {
        _closeConfirmed = true;
        _win.Invoke(() => _win.Close());
        // otwarte okno systemowe (np. wybór pliku) potrafi zatrzymać zamykanie; praca jest już zapisana
        _ = Task.Run(async () => { await Task.Delay(4000); Wznowienie.Stop(); Environment.Exit(0); });
    }

    /// <summary>Oddaje stronie dokumenty zapamiętane przed aktualizacją. Kopia znika dopiero, gdy strona potwierdzi otwarcie.</summary>
    private void Restore((string dir, JsonObject state) kept)
    {
        var docs = kept.state["docs"]!.AsArray();
        int n = _restoring.Count;
        _restoring.Add((kept.dir, docs));
        var list = new JsonArray();
        foreach (var d in docs)
        {
            var o = d!.DeepClone().AsObject();
            string file = (string?)o["file"] is { } f ? Path.Combine(kept.dir, Path.GetFileName(f)) : (string?)o["path"] ?? "";
            o["url"] = File.Exists(file) ? _server.RegisterDocument(file) : null;
            list.Add(o);
        }
        Send(new JsonObject { ["event"] = "wznow", ["n"] = n, ["docs"] = list, ["active"] = (int?)kept.state["active"] ?? 0 });
    }

    private void Restored(int n, int doc)
    {
        var (dir, docs) = _restoring[n];
        docs[doc] = null;
        if (docs.All(d => d == null)) Wznowienie.Remove(dir);
    }

    private void Send(JsonObject msg) => _win.SendWebMessage(msg.ToJsonString());

    private void Error(string message) => Send(new JsonObject { ["event"] = "error", ["message"] = message });

    private async Task SetLinuxDefault()
    {
        bool ok;
        try { ok = await Task.Run(LinuxPdfAssociation.SetDefault); }
        catch { ok = false; }
        _win.Invoke(() => Send(new JsonObject { ["event"] = "defaultResult", ["ok"] = ok }));
    }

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
                case "pref": _prefs.Set((string?)m["key"] ?? "", (string?)m["value"]); break;
                case "recoveryEnabled":
                case "recoverySetEnabled":
                case "recoveryList":
                case "recoveryPut":
                case "recoveryRemove":
                case "recoveryGet": RecoveryMessage(m, cmd); break;
                case "wznowStan": WorkState(m); break;
                case "wznowGotowe": Restored((int)m["n"]!, (int)m["doc"]!); break;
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
                case "pakerFolder": _ = SaveFolder(m); break;
                case "link": Platform.OpenUrl((string)m["url"]!); break;
                case "setDefault":
                    if (OperatingSystem.IsLinux()) _ = SetLinuxDefault();
                    else if (AppEnv.IsPackaged || !OperatingSystem.IsWindows()) Platform.OpenDefaultAppsSettings();
                    else WindowsDefault.Ask(ok => _win.Invoke(() => Send(new JsonObject { ["event"] = "defaultResult", ["ok"] = ok })));
                    break;
                case "closeConfirmed": _closeConfirmed = true; _win.Close(); break;
                case "fullscreen": _win.SetFullScreen((bool?)m["value"] ?? false); break;
                case "openSibling": OpenSibling((string?)m["path"], (int?)m["step"] ?? 1); break;
                case "saveFile": _ = SaveFile(m); break;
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
            ["canSetDefault"] = !(OperatingSystem.IsWindows() && !AppEnv.IsPackaged && WindowsDefault.IsDefault()),
            ["askDefault"] = OperatingSystem.IsWindows() && !AppEnv.IsPackaged,
            ["recent"] = RecentJson(),
            ["repo"] = Updater.Repo,
            // wersję z Microsoft Store aktualizuje Sklep – bez własnego aktualizatora
            ["store"] = AppEnv.IsPackaged,
            ["siblings"] = true,
            ["fullscreen"] = true,
            ["saveFile"] = true,
        });
        foreach (var d in Wznowienie.Waiting()) if (Wznowienie.Claim(d) is { } k) Restore(k); // przed plikiem z uruchomienia: on ma zostać na wierzchu
        Wznowienie.Listen(SaveWork, () => { _saving = null; Wznowienie.Remove(_savedDir); _savedDir = null; }, CloseForUpdate);
        _ready = true;
        if (_startFile != null)
        {
            Open(_startFile);
            _startFile = null;
        }
        foreach (var q in _queued) Open(q);
        _queued.Clear();
        if (OperatingSystem.IsWindows() && !AppEnv.IsPackaged) _ = InstallerAsksDefault();
        if (autoUpdate && !AppEnv.IsPackaged) _ = Updater.CheckAsync(Send, manual: false);
    }

    /// <summary>Pole „Ustaw jako domyślny” na końcu instalacji: znacznik może pojawić się chwilę po uruchomieniu programu.</summary>
    private async Task InstallerAsksDefault()
    {
        for (int i = 0; i < 8 && OperatingSystem.IsWindows(); i++)
        {
            if (WindowsDefault.AskedByInstaller())
            {
                if (!WindowsDefault.IsDefault()) _win.Invoke(() => Send(new JsonObject { ["event"] = "askDefault" }));
                return;
            }
            await Task.Delay(1000);
        }
    }

    private JsonArray RecentJson()
    {
        var arr = new JsonArray();
        foreach (var p in Recent.List())
            arr.Add(new JsonObject { ["name"] = Path.GetFileName(p), ["path"] = p });
        return arr;
    }

    private void SendRecent() => Send(new JsonObject { ["event"] = "recent", ["recent"] = RecentJson() });

    /// <summary>Plik z drugiego uruchomienia programu (dwuklik na kolejnym PDF) – nowa karta w tym oknie.</summary>
    public void OpenFromOtherInstance(string path)
    {
        _win.Invoke(() =>
        {
            if (_ready) Open(path); else _queued.Add(path);
            try
            {
                _win.SetMinimized(false);
                _win.SetTopMost(true);
                _win.SetTopMost(false);
            }
            catch { }
        });
    }

    /// <summary>Poprzedni / następny plik PDF w tym samym folderze (kolejność jak w Eksploratorze).</summary>
    private void OpenSibling(string? path, int step)
    {
        if (string.IsNullOrEmpty(path) || !File.Exists(path)) return;
        string dir = Path.GetDirectoryName(path)!;
        var files = Directory.GetFiles(dir)
            .Where(f => f.EndsWith(".pdf", StringComparison.OrdinalIgnoreCase))
            .OrderBy(f => Path.GetFileName(f), NaturalComparer.Instance)
            .ToList();
        var cmp = OperatingSystem.IsWindows() ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal;
        int i = files.FindIndex(f => string.Equals(f, path, cmp));
        int j = i + step;
        if (i < 0 || j < 0 || j >= files.Count)
        {
            Send(new JsonObject { ["event"] = "noSibling", ["step"] = step });
            return;
        }
        Open(files[j], replace: true);
    }

    /// <summary>Zapis dowolnego pliku (załącznik z PDF, wycięty obraz).</summary>
    private async Task SaveFile(JsonObject m)
    {
        byte[] data = TakeBlob(m);
        string name = (string?)m["name"] ?? "plik";
        string ext = Path.GetExtension(name);
        string suggested = Path.Combine(PakerFolder.Ready(), name);
        var filters = string.IsNullOrEmpty(ext)
            ? new[] { (Lang.T("Wszystkie pliki"), new[] { "*.*" }) }
            : new[] { (ext.TrimStart('.').ToUpperInvariant(), new[] { "*" + ext }), (Lang.T("Wszystkie pliki"), new[] { "*.*" }) };
        string? path = await _win.ShowSaveFileAsync(Lang.T("Zapisz plik"), suggested, filters);
        if (string.IsNullOrEmpty(path)) return;
        if (!string.IsNullOrEmpty(ext) && !Path.HasExtension(path)) path += ext;
        try
        {
            await File.WriteAllBytesAsync(path, data);
            string done = path;
            _win.Invoke(() => Send(new JsonObject { ["event"] = "fileSaved", ["name"] = Path.GetFileName(done) }));
        }
        catch (Exception ex)
        {
            _win.Invoke(() => Error(ex.Message));
        }
    }

    private void Open(string path, bool replace = false)
    {
        if (!File.Exists(path))
        {
            Recent.Remove(path);
            SendRecent();
            Error(Path.GetFileName(path) + ": nie znaleziono pliku / file not found");
            return;
        }
        // odpowiedź na pytanie Windows „czym otwierać PDF”: dokument jest tylko przykładem
        if (OperatingSystem.IsWindows() && string.Equals(path, WindowsDefault.SamplePath, StringComparison.OrdinalIgnoreCase))
        {
            if (!WindowsDefault.IsDefault()) Send(new JsonObject { ["event"] = "defaultMissed" });
            return;
        }
        Recent.Add(path);
        Send(new JsonObject
        {
            ["event"] = "load",
            ["name"] = Path.GetFileName(path),
            ["path"] = path,
            ["url"] = _server.RegisterDocument(path),
            ["replace"] = replace,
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

    /// <summary>Folder zapisu z okna ustawień: odczyt, zmiana, powrót do domyślnego i otwarcie.</summary>
    private async Task SaveFolder(JsonObject m)
    {
        string act = (string?)m["act"] ?? "";
        try
        {
            if (act == "pick")
            {
                var d = (await _win.ShowOpenFolderAsync(Lang.T("Zapisz plik"), PakerFolder.Ready(), false))?.FirstOrDefault();
                if (!string.IsNullOrEmpty(d)) PakerFolder.Choose(d);
            }
            else if (act == "reset") PakerFolder.Choose("");
            else if (act == "open") Platform.OpenFolder(PakerFolder.Ready());
        }
        catch (Exception ex) { _win.Invoke(() => Error(ex.Message)); }
        string dir = PakerFolder.Current; bool standard = PakerFolder.IsStandard; int id = (int?)m["id"] ?? 0;
        _win.Invoke(() => Send(new JsonObject { ["event"] = "pakerFolder", ["id"] = id, ["dir"] = dir, ["standard"] = standard }));
    }

    private async Task Save(JsonObject m)
    {
        byte[] data = TakeBlob(m);
        string name = (string?)m["name"] ?? "dokument.pdf";
        string? path = (string?)m["path"];
        bool saveAs = (bool?)m["saveAs"] ?? false;
        if (saveAs || string.IsNullOrEmpty(path))
        {
            string dir = !string.IsNullOrEmpty(path) ? Path.GetDirectoryName(path)! : PakerFolder.Ready();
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

/// <summary>Jedno okno programu: kolejne pliki z dwukliku trafiają jako karty do już otwartego okna.</summary>
internal static class SingleInstance
{
    private static string PipeName
    {
        get
        {
            string user = new string(Environment.UserName.Where(char.IsLetterOrDigit).ToArray());
            return "PakerReader-" + (user.Length > 0 ? user : "u");
        }
    }

    public static bool TrySend(string path)
    {
        try
        {
            using var c = new System.IO.Pipes.NamedPipeClientStream(".", PipeName, System.IO.Pipes.PipeDirection.Out);
            c.Connect(400);
            var bytes = System.Text.Encoding.UTF8.GetBytes(path);
            c.Write(bytes, 0, bytes.Length);
            c.Flush();
            return true;
        }
        catch { return false; }
    }

    public static void Listen(Action<string> onFile)
    {
        _ = Task.Run(async () =>
        {
            while (true)
            {
                try
                {
                    using var s = new System.IO.Pipes.NamedPipeServerStream(PipeName, System.IO.Pipes.PipeDirection.In, 1,
                        System.IO.Pipes.PipeTransmissionMode.Byte, System.IO.Pipes.PipeOptions.Asynchronous);
                    await s.WaitForConnectionAsync();
                    using var r = new StreamReader(s, System.Text.Encoding.UTF8);
                    string p = (await r.ReadToEndAsync()).Trim();
                    if (p.Length > 0 && File.Exists(p)) onFile(p);
                }
                catch (IOException) { return; } // inne okno już nasłuchuje
                catch { await Task.Delay(500); }
            }
        });
    }
}

/// <summary>Porządek „naturalny”: plik2 przed plik10, bez względu na wielkość liter.</summary>
internal sealed class NaturalComparer : IComparer<string>
{
    public static readonly NaturalComparer Instance = new();

    public int Compare(string? a, string? b)
    {
        a ??= ""; b ??= "";
        int i = 0, j = 0;
        while (i < a.Length && j < b.Length)
        {
            if (char.IsDigit(a[i]) && char.IsDigit(b[j]))
            {
                int si = i, sj = j;
                while (i < a.Length && char.IsDigit(a[i])) i++;
                while (j < b.Length && char.IsDigit(b[j])) j++;
                string na = a[si..i].TrimStart('0'), nb = b[sj..j].TrimStart('0');
                if (na.Length != nb.Length) return na.Length - nb.Length;
                int c = string.CompareOrdinal(na, nb);
                if (c != 0) return c;
            }
            else
            {
                int c = string.Compare(a[i].ToString(), b[j].ToString(), StringComparison.CurrentCultureIgnoreCase);
                if (c != 0) return c;
                i++; j++;
            }
        }
        return (a.Length - i) - (b.Length - j);
    }
}
