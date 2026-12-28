#if WIN7
// Okno programu na starszych Windows. Photino potrzebuje WebView2 i 64 bitów, więc rysuje je Electron 22 z folderu „okno”,
// a program rozmawia z nim przez 127.0.0.1 (wiersze JSON, jednorazowy klucz). Klasa ma tyle z Photino, ile używają programy. Wspólny plik rodziny Paker.
using System.Collections.Concurrent;
using System.Diagnostics;
using System.Drawing;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;

namespace Photino.NET;

internal sealed class PhotinoWindow
{
    private readonly JsonObject _cfg = new();
    private readonly BlockingCollection<Action> _loop = new();
    private readonly ConcurrentDictionary<int, TaskCompletionSource<string[]>> _dialogs = new();
    private readonly object _lock = new();
    private readonly List<string> _waiting = new();
    private StreamWriter? _out;
    private Action<object?, string>? _message;
    private Func<object?, EventArgs, bool>? _closing;
    private int _ids, _loopThread = -1;
    private bool _closed;

    public Size Size { get; private set; }
    public bool Maximized { get; private set; }

    public PhotinoWindow SetLogVerbosity(int v) => this;
    public PhotinoWindow SetUseOsDefaultSize(bool v) => this;
    public PhotinoWindow Center() => this;
    public PhotinoWindow SetContextMenuEnabled(bool v) => this;
    public PhotinoWindow SetDevToolsEnabled(bool v) => Set("dev", v);
    public PhotinoWindow SetTemporaryFilesPath(string v) => Set("data", v);
    public PhotinoWindow SetIconFile(string v) => Set("icon", v);
    public PhotinoWindow SetSize(Size v) { Size = v; Set("w", v.Width); return Set("h", v.Height); }
    public PhotinoWindow SetMinSize(int w, int h) { Set("minW", w); return Set("minH", h); }
    public PhotinoWindow SetMaximized(bool v) { Maximized = v; return Set("max", v); }
    public PhotinoWindow SetTitle(string v) { if (_loopThread < 0) return Set("title", v); return Command("title", v); }
    public PhotinoWindow SetFullScreen(bool v) => Command("full", v);
    public PhotinoWindow SetMinimized(bool v) => Command("min", v);
    public PhotinoWindow SetTopMost(bool v) => Command("top", v);
    public PhotinoWindow RegisterWebMessageReceivedHandler(Action<object?, string> h) { _message = h; return this; }
    public PhotinoWindow RegisterWindowClosingHandler(Func<object?, EventArgs, bool> h) { _closing = h; return this; }
    public PhotinoWindow Load(string url) => Set("url", url);

    private PhotinoWindow Set(string k, JsonNode? v) { _cfg[k] = v; return this; }
    private PhotinoWindow Command(string t, JsonNode? v) { Write(new JsonObject { ["t"] = t, ["v"] = v }); return this; }

    public void SendWebMessage(string message) => Command("msg", message);

    public PhotinoWindow Invoke(Action work)
    {
        if (Environment.CurrentManagedThreadId == _loopThread) work();
        else try { _loop.Add(work); } catch (InvalidOperationException) { /* okno już zamknięte */ }
        return this;
    }

    public void Close() => Invoke(TryClose);

    private void TryClose()
    {
        if (_closed || _closing?.Invoke(this, EventArgs.Empty) == true) return;
        _closed = true; Command("close", null); _loop.CompleteAdding();
    }

    public Task<string[]> ShowOpenFileAsync(string title, string? defaultPath, bool multiSelect, (string Name, string[] Extensions)[]? filters = null) => Dialog("open", title, defaultPath, multiSelect, filters);
    public Task<string[]> ShowOpenFolderAsync(string title, string? defaultPath, bool multiSelect) => Dialog("folder", title, defaultPath, multiSelect, null);
    public async Task<string?> ShowSaveFileAsync(string title, string? defaultPath, (string Name, string[] Extensions)[]? filters = null) => (await Dialog("save", title, defaultPath, false, filters)).FirstOrDefault();

    private Task<string[]> Dialog(string kind, string title, string? path, bool multi, (string Name, string[] Extensions)[]? filters)
    {
        int id = Interlocked.Increment(ref _ids);
        var done = _dialogs[id] = new TaskCompletionSource<string[]>(TaskCreationOptions.RunContinuationsAsynchronously);
        var list = new JsonArray();
        foreach (var f in filters ?? Array.Empty<(string, string[])>())
        {
            var ext = new JsonArray();
            foreach (var e in f.Extensions) ext.Add(e.TrimStart('*').TrimStart('.') is { Length: > 0 } x ? x : "*");
            list.Add(new JsonObject { ["name"] = f.Name, ["extensions"] = ext });
        }
        Write(new JsonObject { ["t"] = "dialog", ["id"] = id, ["kind"] = kind, ["title"] = title, ["path"] = path, ["multi"] = multi, ["filters"] = list });
        return done.Task;
    }

    private void Write(JsonObject m)
    {
        string line = m.ToJsonString();
        lock (_lock)
        {
            if (_out == null) { _waiting.Add(line); return; }
            try { _out.Write(line + "\n"); _out.Flush(); } catch (IOException) { } catch (ObjectDisposedException) { }
        }
    }

    public void WaitForClose()
    {
        _loopThread = Environment.CurrentManagedThreadId;
        string key = Convert.ToHexString(RandomNumberGenerator.GetBytes(24)), dir = Path.Combine(AppContext.BaseDirectory, "okno");
        var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        var start = new ProcessStartInfo(Environment.GetEnvironmentVariable("PAKER_OKNO") ?? Path.Combine(dir, "PakerOkno.exe")) { UseShellExecute = false };
        foreach (var a in (Environment.GetEnvironmentVariable("PAKER_OKNO_ARGS") ?? "").Split('|', StringSplitOptions.RemoveEmptyEntries)) start.ArgumentList.Add(a);
        start.Environment["PAKER_OKNO_ADRES"] = ((IPEndPoint)listener.LocalEndpoint).Port + ":" + key;
        using var shell = Process.Start(start) ?? throw new IOException("okno");
        shell.EnableRaisingEvents = true;
        shell.Exited += (_, _) => { try { _loop.CompleteAdding(); } catch (ObjectDisposedException) { } try { listener.Stop(); } catch { } };
        if (shell.HasExited) _loop.CompleteAdding();
        new Thread(() => Read(listener, key)) { IsBackground = true }.Start();
        foreach (var work in _loop.GetConsumingEnumerable()) work();
        try { if (!shell.WaitForExit(4000)) shell.Kill(true); } catch { }
        foreach (var d in _dialogs.Values) d.TrySetResult(Array.Empty<string>());
    }

    private void Read(TcpListener listener, string key)
    {
        try
        {
            StreamReader reader;
            while (true)
            {
                var client = listener.AcceptTcpClient(); client.NoDelay = true;
                reader = new StreamReader(client.GetStream(), new UTF8Encoding(false));
                client.ReceiveTimeout = 5000; string? first = null; try { first = reader.ReadLine(); } catch (IOException) { }
                if (first != key) { client.Dispose(); continue; } // obcy program na tym komputerze
                client.ReceiveTimeout = 0; listener.Stop();
                lock (_lock)
                {
                    _out = new StreamWriter(client.GetStream(), new UTF8Encoding(false));
                    _out.Write(new JsonObject { ["t"] = "start", ["v"] = JsonNode.Parse(_cfg.ToJsonString()) }.ToJsonString() + "\n");
                    foreach (var l in _waiting) _out.Write(l + "\n");
                    _waiting.Clear(); _out.Flush();
                }
                break;
            }
            while (reader.ReadLine() is { } line)
            {
                if (JsonNode.Parse(line) is not JsonObject m) continue;
                switch ((string?)m["t"])
                {
                    case "msg": { string text = (string?)m["v"] ?? ""; Invoke(() => _message?.Invoke(this, text)); break; }
                    case "state": { var s = new Size((int)m["w"]!, (int)m["h"]!); bool max = (bool)m["max"]!; Invoke(() => { Maximized = max; if (!max) Size = s; }); break; }
                    case "closing": Invoke(TryClose); break;
                    case "dialog": if (_dialogs.TryRemove((int)m["id"]!, out var d)) d.TrySetResult(m["files"]!.AsArray().Select(x => (string)x!).ToArray()); break;
                }
            }
        }
        catch (Exception e) when (e is IOException or SocketException or ObjectDisposedException or InvalidOperationException) { }
        try { _loop.CompleteAdding(); } catch (ObjectDisposedException) { }
    }
}

/// <summary>Metody z .NET 8, których nie ma .NET 6.</summary>
internal static class StarszeNet
{
    public static JsonNode DeepClone(this JsonNode node) => JsonNode.Parse(node.ToJsonString())!;
    public static Task<string> ReadToEndAsync(this TextReader reader, CancellationToken ct) => reader.ReadToEndAsync().WaitAsync(ct);
}
#endif
