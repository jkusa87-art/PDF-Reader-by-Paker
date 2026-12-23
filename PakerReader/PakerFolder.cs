/// <summary>
/// Folder zapisu wspólny dla programów Paker: domyślnie Pulpit/Paker/&lt;nazwa programu&gt;, do zmiany w ustawieniach.
/// Plik wspólny (wspolne/zapis/PakerFolder.cs). Na początku programu: PakerFolder.Init("Skaner IP", "IP Scanner", odczyt, zapis).
/// </summary>
internal static class PakerFolder
{
    private static string _pl = "", _en = "";
    private static Func<string, string> _get = _ => "";
    private static Action<string, string> _set = (_, _) => { };

    public static void Init(string pl, string en, Func<string, string> get, Action<string, string> set) { _pl = pl; _en = en; _get = get; _set = set; }

    private static string Desktop()
    {
        string home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        string d = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory, Environment.SpecialFolderOption.DoNotVerify);
        return d.Length > 0 ? d : Path.Combine(home, "Desktop");
    }

    /// <summary>Pulpit/Paker/nazwa. Nazwa zostaje na stałe, także po zmianie języka programu.</summary>
    public static string Standard
    {
        get
        {
            string n = _get("saveName");
            if (n != _pl && n != _en) { n = System.Globalization.CultureInfo.InstalledUICulture.TwoLetterISOLanguageName == "pl" ? _pl : _en; _set("saveName", n); }
            return Path.Combine(Desktop(), "Paker", n);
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
        return Desktop();
    }
}
