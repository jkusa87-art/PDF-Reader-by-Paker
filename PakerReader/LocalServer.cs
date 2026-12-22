using System.Collections.Concurrent;
using System.Net;
using System.Net.Sockets;
using System.Text;

namespace PakerReader;

/// <summary>
/// Mały serwer HTTP tylko dla 127.0.0.1: podaje interfejs (folder web) i otwierane pliki PDF.
/// Adres zawiera losowy klucz, więc inne programy i strony internetowe nie mają do niego dostępu.
/// </summary>
internal sealed class LocalServer : IDisposable
{
    private readonly TcpListener _listener;
    private readonly string _root;
    private readonly string _token = Guid.NewGuid().ToString("N");
    private readonly ConcurrentDictionary<string, string> _docs = new();
    private readonly CancellationTokenSource _cts = new();

    public string BaseUrl { get; }

    private readonly WebPrefs? _prefs;

    public LocalServer(string webRoot, WebPrefs? prefs = null)
    {
        _prefs = prefs;
        _root = Path.GetFullPath(webRoot);
        _listener = new TcpListener(IPAddress.Loopback, 0);
        _listener.Start();
        int port = ((IPEndPoint)_listener.LocalEndpoint).Port;
        BaseUrl = $"http://127.0.0.1:{port}/{_token}/";
        _ = AcceptLoop();
    }

    /// <summary>Udostępnia plik z dysku pod jednorazowym adresem.</summary>
    public string RegisterDocument(string path)
    {
        string id = Guid.NewGuid().ToString("N");
        _docs[id] = path;
        return BaseUrl + "__doc/" + id;
    }

    private async Task AcceptLoop()
    {
        while (!_cts.IsCancellationRequested)
        {
            TcpClient client;
            try { client = await _listener.AcceptTcpClientAsync(_cts.Token); }
            catch { break; }
            _ = Task.Run(() => Handle(client));
        }
    }

    private async Task Handle(TcpClient client)
    {
        using var _ = client;
        try
        {
            client.NoDelay = true;
            var stream = client.GetStream();
            while (true)
            {
                string? request = await ReadHeaders(stream);
                if (request == null) return;
                var firstLine = request.Split("\r\n")[0].Split(' ');
                if (firstLine.Length < 2) return;
                string method = firstLine[0], target = firstLine[1];
                bool keepAlive = !request.Contains("Connection: close", StringComparison.OrdinalIgnoreCase);
                await Respond(stream, method, target, keepAlive);
                if (!keepAlive) return;
            }
        }
        catch { /* połączenie zamknięte */ }
    }

    private static async Task<string?> ReadHeaders(NetworkStream stream)
    {
        var buf = new List<byte>(1024);
        var one = new byte[1];
        while (buf.Count < 32768)
        {
            int n = await stream.ReadAsync(one);
            if (n == 0) return null;
            buf.Add(one[0]);
            int c = buf.Count;
            if (c >= 4 && buf[c - 4] == '\r' && buf[c - 3] == '\n' && buf[c - 2] == '\r' && buf[c - 1] == '\n')
                return Encoding.ASCII.GetString(buf.ToArray());
        }
        return null;
    }

    private async Task Respond(NetworkStream s, string method, string target, bool keepAlive)
    {
        string path = target.Split('?', '#')[0];
        string prefix = "/" + _token + "/";
        if (method != "GET" && method != "HEAD" || !path.StartsWith(prefix))
        {
            await Send(s, 404, "text/plain", Encoding.UTF8.GetBytes("Not found"), keepAlive, method == "HEAD");
            return;
        }
        string rel = Uri.UnescapeDataString(path[prefix.Length..]);
        if (_prefs != null && rel == "__prefs.js")
        {
            await Send(s, 200, "text/javascript; charset=utf-8", _prefs.Script(), keepAlive, method == "HEAD");
            return;
        }
        string? file = null;
        string mime;
        if (rel.StartsWith("__doc/"))
        {
            _docs.TryGetValue(rel[6..], out file);
            mime = "application/pdf";
        }
        else
        {
            if (rel.Length == 0) rel = "index.html";
            string full = Path.GetFullPath(Path.Combine(_root, rel.Replace('/', Path.DirectorySeparatorChar)));
            if (full.StartsWith(_root + Path.DirectorySeparatorChar, StringComparison.Ordinal)) file = full;
            mime = Mime(Path.GetExtension(full));
        }
        if (file == null || !File.Exists(file))
        {
            await Send(s, 404, "text/plain", Encoding.UTF8.GetBytes("Not found"), keepAlive, method == "HEAD");
            return;
        }
        byte[] data;
        try { data = await File.ReadAllBytesAsync(file); }
        catch (Exception ex)
        {
            await Send(s, 500, "text/plain", Encoding.UTF8.GetBytes(ex.Message), keepAlive, method == "HEAD");
            return;
        }
        if (_prefs != null && rel == "index.html") // pamięć interfejsu musi być wczytana przed resztą skryptów
            data = Encoding.UTF8.GetBytes(Encoding.UTF8.GetString(data).Replace("<meta charset=\"utf-8\">", "<meta charset=\"utf-8\"><script src=\"__prefs.js\"></script>"));
        await Send(s, 200, mime, data, keepAlive, method == "HEAD");
    }

    private static async Task Send(NetworkStream s, int code, string mime, byte[] body, bool keepAlive, bool headOnly)
    {
        string status = code switch { 200 => "OK", 404 => "Not Found", _ => "Error" };
        string head = $"HTTP/1.1 {code} {status}\r\n" +
                      $"Content-Type: {mime}\r\n" +
                      $"Content-Length: {body.Length}\r\n" +
                      "Cache-Control: no-store\r\n" +
                      "X-Content-Type-Options: nosniff\r\n" +
                      (keepAlive ? "Connection: keep-alive\r\n" : "Connection: close\r\n") +
                      "\r\n";
        await s.WriteAsync(Encoding.ASCII.GetBytes(head));
        if (!headOnly) await s.WriteAsync(body);
        await s.FlushAsync();
    }

    private static string Mime(string ext) => ext.ToLowerInvariant() switch
    {
        ".html" => "text/html; charset=utf-8",
        ".js" or ".mjs" => "text/javascript; charset=utf-8",
        ".css" => "text/css; charset=utf-8",
        ".json" => "application/json; charset=utf-8",
        ".ftl" => "text/plain; charset=utf-8",
        ".svg" => "image/svg+xml",
        ".webp" => "image/webp",
        ".png" => "image/png",
        ".wasm" => "application/wasm",
        ".ttf" => "font/ttf",
        ".otf" => "font/otf",
        _ => "application/octet-stream",
    };

    public void Dispose()
    {
        _cts.Cancel();
        try { _listener.Stop(); } catch { }
    }
}
