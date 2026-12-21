using PakerReader;
using System.Text;
using System.ComponentModel;
static void Check(bool ok) { if (!ok) throw new Exception("Recovery assertion failed"); }
static void Reject(Action action) { try { action(); } catch (IOException) { return; } throw new Exception("Expected IOException"); }
string root = Path.Combine(Path.GetTempPath(), "paker-test-" + Guid.NewGuid().ToString("N"));
try {
    var a = new RecoveryFiles(root);
    var id = Guid.NewGuid().ToString("N");
    byte[] data = Encoding.ASCII.GetBytes("%PDF-1.7\n");
    Check(!a.Enabled);
    Reject(() => a.Put(id, "doc.pdf", data));
    Check(a.SetEnabled(true));
    a.Put(id, "/private/doc.pdf", data);
    var b = new RecoveryFiles(root);
    Check(b.Enabled && b.List().Count == 1);
    var (meta, bytes) = b.Get(id);
    Check((string?)meta["name"] == "doc.pdf" && bytes.SequenceEqual(data));
    Reject(() => b.Put(id, "bad", new byte[10]));
    Check(b.Get(id).bytes.SequenceEqual(data));
    Reject(() => b.Put("../unsafe", "doc.pdf", data));
    for (int i = 0; i < 7; i++) b.Put(Guid.NewGuid().ToString("N"), "doc.pdf", data);
    Reject(() => b.Put(Guid.NewGuid().ToString("N"), "doc.pdf", data));
    b.Put(id, "replacement.pdf", data);
    Check((string?)a.Get(id).meta["name"] == "replacement.pdf");
    b.Remove(id);
    Check(a.List().Count == 7 && !b.SetEnabled(false));
    Reject(() => a.Put(id, "doc.pdf", data));
    Console.WriteLine("Native recovery: PASS");
    string dataHome = Path.Combine(root, "xdg data");
    string executable = Path.Combine(root, "Paker $PDF%20.AppImage");
    string? assigned = null;
    (int, string) Fake(string cmd, string[] args)
    {
        if (cmd == "update-desktop-database") return (0, "");
        if (cmd == "gio")
        {
            if (args.Length == 3) { assigned = args[2]; return (0, ""); }
            return (0, "Default application for application/pdf: " + assigned + "\n");
        }
        Check(cmd == "xdg-mime");
        if (args[0] == "default") { assigned = args[1]; return (0, ""); }
        return (0, assigned + "\n");
    }
    Check(LinuxPdfAssociation.Configure(executable, dataHome, false, Fake));
    Check(assigned == LinuxPdfAssociation.PortableId);
    var desktop = File.ReadAllText(Path.Combine(dataHome, "applications", LinuxPdfAssociation.PortableId));
    Check(desktop.Contains("MimeType=application/pdf;") && desktop.Contains("%%20") && desktop.Contains(" %f"));
    Check(LinuxPdfAssociation.Configure(executable, dataHome, true, Fake));
    Check(assigned == LinuxPdfAssociation.InstalledId);
    Check(!LinuxPdfAssociation.Configure(executable, dataHome, true, (_, _) => (1, "")));
    Check(!LinuxPdfAssociation.Configure(executable, dataHome, true, (_, _) => (0, "other.desktop")));
    Reject(() => LinuxPdfAssociation.DesktopEntry("relative"));
    // A successful xdg-mime query is not sufficient if GIO rejects the entry.
    Check(!LinuxPdfAssociation.Configure(executable, dataHome, true, (cmd, args) =>
        cmd == "gio" && args.Length == 2 ? (0, "No default applications") : Fake(cmd, args)));
    (int, string) NoGio(string cmd, string[] args) =>
        cmd == "gio" ? throw new Win32Exception(2) : Fake(cmd, args);
    Check(LinuxPdfAssociation.Configure(executable, dataHome, true, NoGio));
    Console.WriteLine("Linux PDF association unit tests: PASS");
    if (OperatingSystem.IsLinux() && Environment.GetEnvironmentVariable("PAKER_TEST_REAL_MIME") == "1")
        TestRealMime(root);
} finally { if (Directory.Exists(root)) Directory.Delete(root, true); }

static void TestRealMime(string root)
{
    // Do not change the runner's default applications. Both XDG config and
    // system/user desktop entry lookup are isolated to the temporary profile.
    string sandbox = Path.Combine(root, "mime-test");
    var variables = new Dictionary<string, string?>
    {
        ["HOME"] = Path.Combine(sandbox, "home"),
        ["XDG_CONFIG_HOME"] = Path.Combine(sandbox, "config"),
        ["XDG_DATA_HOME"] = Path.Combine(sandbox, "data"),
        ["XDG_CONFIG_DIRS"] = Path.Combine(sandbox, "config-system"),
        ["XDG_DATA_DIRS"] = Path.Combine(sandbox, "data-system"),
        ["XDG_CURRENT_DESKTOP"] = "X-Cinnamon",
        ["DESKTOP_SESSION"] = "cinnamon",
        ["DISPLAY"] = null, ["WAYLAND_DISPLAY"] = null, ["DBUS_SESSION_BUS_ADDRESS"] = null,
        ["PAKER_TEST_RECEIPT"] = Path.Combine(sandbox, "receipt")
    };
    var previous = variables.Keys.ToDictionary(k => k, Environment.GetEnvironmentVariable);
    try
    {
        foreach (string k in new[] { "HOME", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CONFIG_DIRS", "XDG_DATA_DIRS" })
            Directory.CreateDirectory(variables[k]!);
        foreach (var kv in variables) Environment.SetEnvironmentVariable(kv.Key, kv.Value);
        // Share only the system MIME type database, not its desktop associations.
        Directory.CreateSymbolicLink(Path.Combine(variables["XDG_DATA_DIRS"]!, "mime"), "/usr/share/mime");
        string exe = Path.Combine(sandbox, "Paker $PDF%20.AppImage");
        File.WriteAllText(exe, "#!/bin/sh\nprintf '%s' \"$1\" > \"$PAKER_TEST_RECEIPT\"\n");
        File.SetUnixFileMode(exe, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
        string pdf = Path.Combine(sandbox, "test document.pdf");
        File.WriteAllText(pdf, "%PDF-1.7\n");
        string installedDir = Path.Combine(variables["XDG_DATA_DIRS"]!, "applications");
        Directory.CreateDirectory(installedDir);
        string installed = Path.Combine(installedDir, LinuxPdfAssociation.InstalledId);
        File.WriteAllText(installed, LinuxPdfAssociation.DesktopEntry(exe));
        Check(LinuxPdfAssociation.Run("desktop-file-validate", new[] { installed }).Item1 == 0);
        Check(LinuxPdfAssociation.Run("update-desktop-database", new[] { installedDir }).Item1 == 0);
        Check(LinuxPdfAssociation.Configure(exe, variables["XDG_DATA_HOME"]!, true, LinuxPdfAssociation.Run));
        Check(LinuxPdfAssociation.Configure(exe, variables["XDG_DATA_HOME"]!, false, LinuxPdfAssociation.Run));
        string desktop = Path.Combine(variables["XDG_DATA_HOME"]!, "applications", LinuxPdfAssociation.PortableId);
        Check(LinuxPdfAssociation.Run("desktop-file-validate", new[] { desktop }).Item1 == 0);
        Check(LinuxPdfAssociation.Run("gio", new[] { "open", pdf }).Item1 == 0);
        string receipt = variables["PAKER_TEST_RECEIPT"]!;
        Check(SpinWait.SpinUntil(() => File.Exists(receipt) && File.ReadAllText(receipt) == pdf, 5000));
        Console.WriteLine("Real isolated Linux MIME test (Cinnamon environment hint, actual GIO and xdg-mime): PASS");
    }
    finally
    {
        foreach (var kv in previous) Environment.SetEnvironmentVariable(kv.Key, kv.Value);
    }
}
