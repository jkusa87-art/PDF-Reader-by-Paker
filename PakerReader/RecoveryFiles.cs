using System.Text;
using System.Text.Json.Nodes;

namespace PakerReader;

// Desktop WebView ma losowy port w każdym uruchomieniu. Kopie muszą żyć w katalogu użytkownika,
// poza magazynem konkretnego origin. Dane NIE są dodatkowo szyfrowane.
internal sealed class RecoveryFiles
{
    internal const int MaxFile = 32 * 1024 * 1024;
    private const long MaxTotal = 96 * 1024 * 1024;
    private const int MaxCount = 8, MaxHeader = 8192;
    private readonly string _root;
    public RecoveryFiles(string root) { _root = Path.GetFullPath(root); }
    private string EnabledPath => Path.Combine(_root, "enabled");
    public bool Enabled => File.Exists(EnabledPath);

    private void EnsureDirectory()
    {
        if (OperatingSystem.IsWindows()) Directory.CreateDirectory(_root);
#if !WIN7
        else Directory.CreateDirectory(_root, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
#endif
        if ((File.GetAttributes(_root) & FileAttributes.ReparsePoint) != 0) throw new IOException("recoveryUnavailable");
#if !WIN7
        if (!OperatingSystem.IsWindows()) File.SetUnixFileMode(_root, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
#endif
    }
    private FileStream Lock()
    {
        EnsureDirectory();
        var file = new FileStream(Path.Combine(_root, ".lock"), FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None);
        // Niedokończona transakcja po awarii procesu nie może zniszczyć ostatniej kopii.
        try
        {
            foreach (var t in Directory.EnumerateFiles(_root, "*.tmp")) File.Delete(t);
            return file;
        }
        catch { file.Dispose(); throw; }
    }
    private static FileStream CreatePrivate(string path)
    {
        var o = new FileStreamOptions { Mode = FileMode.CreateNew, Access = FileAccess.Write, Share = FileShare.None };
#if !WIN7
        if (!OperatingSystem.IsWindows()) o.UnixCreateMode = UnixFileMode.UserRead | UnixFileMode.UserWrite;
#endif
        return new FileStream(path, o);
    }
    private static string ValidId(string id)
    {
        if (id.Length != 32 || !id.All(Uri.IsHexDigit)) throw new IOException("recoveryInvalid");
        return id.ToLowerInvariant();
    }
    private string PathFor(string id) => Path.Combine(_root, ValidId(id) + ".draft");
    private static string CleanName(string name)
    {
        string n = name.Replace('\\', '/').Split('/').Last();
        if (string.IsNullOrWhiteSpace(n)) n = "document.pdf";
        return n.Length > 200 ? n[..200] : n;
    }

    public bool SetEnabled(bool value)
    {
        using var locked = Lock();
        if (value) { if (!Enabled) using (CreatePrivate(EnabledPath)) { } }
        else File.Delete(EnabledPath);
        return Enabled;
    }

    private static JsonObject Header(FileStream f, string id)
    {
        using var r = new BinaryReader(f, Encoding.UTF8, leaveOpen: true);
        int n = r.ReadInt32();
        if (n <= 0 || n > MaxHeader || f.Length < 4 + n + 5) throw new IOException("recoveryInvalid");
        byte[] raw = r.ReadBytes(n);
        var h = JsonNode.Parse(raw) as JsonObject ?? throw new IOException("recoveryInvalid");
        long count = f.Length - f.Position;
        if ((string?)h["id"] != id || count <= 0 || count > MaxFile || (long?)h["size"] != count) throw new IOException("recoveryInvalid");
        return h;
    }
    private static FileStream Read(string path)
    {
        if ((File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0) throw new IOException("recoveryUnavailable");
        return new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read);
    }
    private List<JsonObject> Records()
    {
        var found = new List<JsonObject>();
        foreach (var path in Directory.EnumerateFiles(_root, "*.draft"))
        {
            string id = ValidId(Path.GetFileNameWithoutExtension(path));
            using var f = Read(path);
            found.Add(Header(f, id));
        }
        return found;
    }
    public JsonArray List()
    {
        using var locked = Lock();
        var list = new JsonArray();
        foreach (var row in Records().OrderByDescending(x => (long?)x["time"] ?? 0)) list.Add(row);
        return list;
    }
    public JsonObject Put(string id, string name, byte[] bytes)
    {
        id = ValidId(id);
        if (bytes.Length > MaxFile) throw new IOException("recoveryTooLarge");
        if (bytes.Length < 5 || !Encoding.ASCII.GetString(bytes, 0, Math.Min(bytes.Length, 1024)).Contains("%PDF-"))
            throw new IOException("recoveryInvalid");
        using var locked = Lock();
        if (!Enabled) throw new IOException("recoveryUnavailable");
        var others = Records().Where(x => (string?)x["id"] != id).ToList();
        if (others.Count >= MaxCount || others.Sum(x => (long?)x["size"] ?? 0) + bytes.Length > MaxTotal)
            throw new IOException("recoveryFull");
        var meta = new JsonObject { ["id"] = id, ["name"] = CleanName(name), ["size"] = bytes.Length, ["time"] = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() };
        byte[] json = Encoding.UTF8.GetBytes(meta.ToJsonString());
        string temp = Path.Combine(_root, Guid.NewGuid().ToString("N") + ".tmp");
        try
        {
            using (var f = CreatePrivate(temp))
            {
                using var w = new BinaryWriter(f, Encoding.UTF8, leaveOpen: true);
                w.Write(json.Length); w.Write(json); w.Write(bytes); w.Flush(); f.Flush(flushToDisk: true);
            }
            File.Move(temp, PathFor(id), overwrite: true);
            return meta;
        }
        finally { if (File.Exists(temp)) File.Delete(temp); }
    }
    public (JsonObject meta, byte[] bytes) Get(string id)
    {
        id = ValidId(id);
        using var locked = Lock();
        using var f = Read(PathFor(id));
        var meta = Header(f, id);
        byte[] bytes = new byte[(int)f.Length - (int)f.Position];
        for (int have = 0; have < bytes.Length;) { int n = f.Read(bytes, have, bytes.Length - have); if (n == 0) throw new EndOfStreamException(); have += n; }
        return (meta, bytes);
    }
    public void Remove(string id)
    {
        using var locked = Lock();
        File.Delete(PathFor(id));
    }
}
