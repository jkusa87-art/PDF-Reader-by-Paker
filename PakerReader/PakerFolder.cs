using System.Runtime.InteropServices;
using System.Text.RegularExpressions;

/// <summary>
/// Folder zapisu wspólny dla programów Paker: domyślnie Pobrane/Paker/&lt;nazwa programu&gt;, do zmiany w ustawieniach.
/// Plik wspólny (wspolne/zapis/PakerFolder.cs). Na początku programu: PakerFolder.Init("Skaner IP", "IP Scanner", odczyt, zapis).
/// </summary>
internal static class PakerFolder
{
    private static string _pl = "", _en = "";
    private static Func<string, string> _get = _ => "";
    private static Action<string, string> _set = (_, _) => { };

    public static void Init(string pl, string en, Func<string, string> get, Action<string, string> set) { _pl = pl; _en = en; _get = get; _set = set; }

    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    private static extern int SHGetKnownFolderPath([MarshalAs(UnmanagedType.LPStruct)] Guid id, uint flags, IntPtr token, out IntPtr path);

    public static string Downloads()
    {
        string home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        try
        {
            if (OperatingSystem.IsWindows())
            {
                if (SHGetKnownFolderPath(new Guid("374DE290-123F-4565-9164-39C4925E467B"), 0, IntPtr.Zero, out var p) == 0)
                {
                    string? s = Marshal.PtrToStringUni(p); Marshal.FreeCoTaskMem(p);
                    if (!string.IsNullOrEmpty(s)) return s;
                }
            }
            else
            {
                string f = Path.Combine(Environment.GetEnvironmentVariable("XDG_CONFIG_HOME") is { Length: > 0 } x ? x : Path.Combine(home, ".config"), "user-dirs.dirs");
                if (File.Exists(f) && Regex.Match(File.ReadAllText(f), "^XDG_DOWNLOAD_DIR=\"(.+)\"", RegexOptions.Multiline) is { Success: true } m)
                    return m.Groups[1].Value.Replace("$HOME", home);
            }
        }
        catch { /* poniżej folder domyślny */ }
        return Path.Combine(home, "Downloads");
    }

    /// <summary>Pobrane/Paker/nazwa. Nazwa zostaje na stałe, także po zmianie języka programu.</summary>
    public static string Standard
    {
        get
        {
            string n = _get("saveName");
            if (n != _pl && n != _en) { n = System.Globalization.CultureInfo.InstalledUICulture.TwoLetterISOLanguageName == "pl" ? _pl : _en; _set("saveName", n); }
            return Path.Combine(Downloads(), "Paker", n);
        }
    }

    private static string Chosen => _get("saveDir") is { Length: > 0 } d && Path.IsPathRooted(d) ? d : "";
    public static string Current => Chosen is { Length: > 0 } d ? d : Standard;
    public static bool IsStandard => Chosen.Length == 0 || Chosen == Standard;
    public static void Choose(string d) => _set("saveDir", d);

    /// <summary>Folder gotowy do zapisu; gdy wybrany zniknął (np. odłączony dysk), wraca do domyślnego.</summary>
    public static string Ready()
    {
        foreach (string d in new[] { Current, Standard })
            try { Directory.CreateDirectory(d); return d; } catch { /* następny */ }
        return Downloads();
    }
}
