using System.Diagnostics;
using System.Globalization;
using System.Net.Http.Headers;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Win32;

namespace PakerReader;

/// <summary>Rzeczy zależne od systemu: linki, skojarzenie z PDF, „Print to PDF by Paker”.</summary>
internal static class Platform
{
    public static void Start(string exe, string arg)
    {
        var psi = new ProcessStartInfo(exe) { UseShellExecute = false };
        psi.ArgumentList.Add(arg);
        Process.Start(psi);
    }

    public static void OpenUrl(string url)
    {
        if (!url.StartsWith("http://", StringComparison.OrdinalIgnoreCase) &&
            !url.StartsWith("https://", StringComparison.OrdinalIgnoreCase) &&
            !url.StartsWith("mailto:", StringComparison.OrdinalIgnoreCase)) return;
        if (OperatingSystem.IsWindows()) Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
        else Start("xdg-open", url);
    }

    /// <summary>Ścieżka do PakerPDF.exe, jeśli zainstalowano „Print to PDF by Paker”.</summary>
    public static string? PrintToPdfPath()
    {
        if (!OperatingSystem.IsWindows()) return null;
        try
        {
            using var hk = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64)
                .OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\PakerPDF");
            if (hk?.GetValue("InstallLocation") is string dir)
            {
                string exe = Path.Combine(dir, "PakerPDF.exe");
                if (File.Exists(exe)) return exe;
            }
        }
        catch { }
        return null;
    }

    /// <summary>Ustawienia „Aplikacje domyślne” – Windows nie pozwala programom zmieniać tego samodzielnie.</summary>
    public static void OpenDefaultAppsSettings()
    {
        if (OperatingSystem.IsWindows())
        {
            RegisterFileType();
            try
            {
                Process.Start(new ProcessStartInfo("ms-settings:defaultapps?registeredAppUser=PDF%20Reader%20by%20Paker") { UseShellExecute = true });
            }
            catch
            {
                Process.Start(new ProcessStartInfo("ms-settings:defaultapps") { UseShellExecute = true });
            }
        }
        else
        {
            try
            {
                var psi = new ProcessStartInfo("xdg-mime") { UseShellExecute = false };
                foreach (var a in new[] { "default", "io.github.jkusa87art.PakerReader.desktop", "application/pdf" }) psi.ArgumentList.Add(a);
                Process.Start(psi);
            }
            catch { }
        }
    }

    /// <summary>Rejestruje program w Windows jako możliwy do otwierania PDF (dla bieżącego użytkownika).</summary>
    public static void RegisterFileType()
    {
        if (!OperatingSystem.IsWindows()) return;
        string exe = Environment.ProcessPath ?? Path.Combine(AppContext.BaseDirectory, "PakerReader.exe");
        const string prog = "PakerReader.PDF";
        using var cls = Registry.CurrentUser.CreateSubKey(@"Software\Classes");
        using (var p = cls.CreateSubKey(prog))
        {
            p.SetValue("", "PDF");
            p.SetValue("FriendlyTypeName", "Dokument PDF");
            using (var ic = p.CreateSubKey("DefaultIcon")) ic.SetValue("", $"\"{exe}\",0");
            using (var c = p.CreateSubKey(@"shell\open\command")) c.SetValue("", $"\"{exe}\" \"%1\"");
        }
        using (var e = cls.CreateSubKey(@".pdf\OpenWithProgids")) e.SetValue(prog, Array.Empty<byte>(), RegistryValueKind.None);
        using (var a = cls.CreateSubKey(@"Applications\PakerReader.exe"))
        {
            a.SetValue("FriendlyAppName", "PDF Reader by Paker");
            using (var c = a.CreateSubKey(@"shell\open\command")) c.SetValue("", $"\"{exe}\" \"%1\"");
            using (var st = a.CreateSubKey("SupportedTypes")) st.SetValue(".pdf", "");
        }
        // „Aplikacje domyślne” w Ustawieniach
        using (var cap = Registry.CurrentUser.CreateSubKey(@"Software\Paker\PDFReader\Capabilities"))
        {
            cap.SetValue("ApplicationName", "PDF Reader by Paker");
            cap.SetValue("ApplicationDescription", "Darmowy czytnik PDF bez reklam / Free ad-free PDF reader");
            cap.SetValue("ApplicationIcon", $"\"{exe}\",0");
            using var fa = cap.CreateSubKey("FileAssociations");
            fa.SetValue(".pdf", prog);
        }
        using (var ra = Registry.CurrentUser.CreateSubKey(@"Software\RegisteredApplications"))
            ra.SetValue("PDF Reader by Paker", @"Software\Paker\PDFReader\Capabilities");
        ShellNotify();
    }

    public static void UnregisterFileType()
    {
        if (!OperatingSystem.IsWindows()) return;
        try
        {
            using var cls = Registry.CurrentUser.OpenSubKey(@"Software\Classes", true);
            cls?.DeleteSubKeyTree("PakerReader.PDF", false);
            cls?.DeleteSubKeyTree(@"Applications\PakerReader.exe", false);
            using (var e = cls?.OpenSubKey(@".pdf\OpenWithProgids", true)) e?.DeleteValue("PakerReader.PDF", false);
            Registry.CurrentUser.DeleteSubKeyTree(@"Software\Paker\PDFReader\Capabilities", false);
            using var ra = Registry.CurrentUser.OpenSubKey(@"Software\RegisteredApplications", true);
            ra?.DeleteValue("PDF Reader by Paker", false);
        }
        catch { }
        ShellNotify();
    }

    [System.Runtime.InteropServices.DllImport("shell32.dll")]
    private static extern void SHChangeNotify(int eventId, int flags, IntPtr item1, IntPtr item2);
    private static void ShellNotify()
    {
        try { SHChangeNotify(0x08000000, 0, IntPtr.Zero, IntPtr.Zero); } catch { }
    }
}

/// <summary>Teksty okien systemowych (otwórz/zapisz) w języku systemu.</summary>
internal static class Lang
{
    private static readonly bool Pl = CultureInfo.CurrentUICulture.Name.StartsWith("pl", StringComparison.OrdinalIgnoreCase)
        || (Environment.GetEnvironmentVariable("LANG") ?? "").StartsWith("pl", StringComparison.OrdinalIgnoreCase);
    public static string T(string pl, string en) => Pl ? pl : en;
}

/// <summary>Ustawienia programu (rozmiar okna, ostatni folder) w pliku JSON.</summary>
internal static class AppSettings
{
    public static string Dir
    {
        get
        {
            string root = OperatingSystem.IsWindows()
                ? Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData)
                : Environment.GetEnvironmentVariable("XDG_CONFIG_HOME") is { Length: > 0 } x ? x
                : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".config");
            string d = Path.Combine(root, "Paker", "PDFReader");
            Directory.CreateDirectory(d);
            return d;
        }
    }

    /// <summary>Dane przeglądarki (ustawienia interfejsu, zapamiętane podpisy).</summary>
    public static string WebDataDir => Path.Combine(Dir, "WebView");

    private static string FilePath => Path.Combine(Dir, "settings.json");

    private static JsonObject Load()
    {
        try { return JsonNode.Parse(File.ReadAllText(FilePath)) as JsonObject ?? new(); } catch { return new(); }
    }

    private static void Store(JsonObject o)
    {
        try { File.WriteAllText(FilePath, o.ToJsonString(new JsonSerializerOptions { WriteIndented = true })); } catch { }
    }

    public static (int w, int h, bool max) WindowSize
    {
        get
        {
            var o = Load();
            int w = (int?)o["width"] ?? 1200, h = (int?)o["height"] ?? 860;
            return (Math.Clamp(w, 420, 8000), Math.Clamp(h, 360, 8000), (bool?)o["maximized"] ?? false);
        }
    }

    public static void SaveWindow(int w, int h, bool max)
    {
        var o = Load();
        o["maximized"] = max;
        if (!max) { o["width"] = w; o["height"] = h; }
        Store(o);
    }

    public static string LastFolder
    {
        get
        {
            var d = (string?)Load()["lastFolder"];
            return d != null && Directory.Exists(d) ? d : Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
        }
        set { var o = Load(); o["lastFolder"] = value; Store(o); }
    }
}

/// <summary>Lista ostatnio otwieranych plików.</summary>
internal static class Recent
{
    private static string FilePath => Path.Combine(AppSettings.Dir, "recent.json");

    public static List<string> List()
    {
        try
        {
            return (JsonSerializer.Deserialize<List<string>>(File.ReadAllText(FilePath)) ?? new())
                .Where(File.Exists).Take(12).ToList();
        }
        catch { return new(); }
    }

    public static void Add(string path)
    {
        var l = List();
        l.RemoveAll(p => string.Equals(p, path, OperatingSystem.IsWindows() ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal));
        l.Insert(0, path);
        Store(l);
    }

    public static void Remove(string path)
    {
        var l = List();
        l.RemoveAll(p => p == path);
        Store(l);
    }

    private static void Store(List<string> l)
    {
        try { File.WriteAllText(FilePath, JsonSerializer.Serialize(l.Take(12))); } catch { }
    }
}

/// <summary>Sprawdza na GitHubie, czy jest nowa wersja (raz na dobę).</summary>
internal static class Updater
{
    public static async Task CheckAsync(Action<JsonObject> notify)
    {
        try
        {
            string stamp = Path.Combine(AppSettings.Dir, "update-check");
            if (File.Exists(stamp) && File.GetLastWriteTimeUtc(stamp) > DateTime.UtcNow.AddDays(-1)) return;
            File.WriteAllText(stamp, DateTime.UtcNow.ToString("o"));

            string repo = typeof(Program).Assembly.GetCustomAttributes(typeof(System.Reflection.AssemblyMetadataAttribute), false)
                .OfType<System.Reflection.AssemblyMetadataAttribute>().FirstOrDefault(a => a.Key == "UpdateRepo")?.Value
                ?? "jkusa87-art/PDF-Reader-by-Paker";
            using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(15) };
            http.DefaultRequestHeaders.UserAgent.Add(new ProductInfoHeaderValue("PakerReader", ReaderWindow.Version));
            var json = JsonNode.Parse(await http.GetStringAsync($"https://api.github.com/repos/{repo}/releases/latest"));
            string tag = ((string?)json?["tag_name"] ?? "").TrimStart('v');
            if (Version.TryParse(tag, out var latest) && Version.TryParse(ReaderWindow.Version, out var cur) && latest > cur)
            {
                notify(new JsonObject
                {
                    ["event"] = "update",
                    ["version"] = tag,
                    ["url"] = (string?)json?["html_url"] ?? $"https://github.com/{repo}/releases/latest",
                });
            }
        }
        catch { /* brak internetu – nic nie szkodzi */ }
    }
}
