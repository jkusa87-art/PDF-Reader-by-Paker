using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Runtime.Versioning;
using Microsoft.Win32;

namespace PakerReader;

/// <summary>
/// Microsoft Edge WebView2 – składnik Windows, w którym rysowane jest okno programu. Windows 11 ma go zawsze,
/// Windows 10 nie zawsze. Photino przy jego braku zapisuje instalator w bieżącym folderze (Program Files – brak praw)
/// i zamyka program bez słowa, dlatego sprawdzamy i doinstalowujemy go sami, zanim powstanie okno.
/// </summary>
[SupportedOSPlatform("windows")]
internal static class WebViewRuntime
{
    private const string BootstrapperUrl = "https://go.microsoft.com/fwlink/p/?LinkId=2124703";
    private const string PageUrl = "https://developer.microsoft.com/microsoft-edge/webview2/#download";
    private const string ClientKey = @"Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}";

    private const string MissingText = "Do działania programu potrzebny jest darmowy składnik Windows – Microsoft Edge WebView2, którego brakuje na tym komputerze.\n\nKliknij OK, aby pobrać go od Microsoftu i zainstalować. Zaraz potem program się uruchomi.";
    private const string FailedText = "Nie udało się zainstalować składnika WebView2. Sprawdź połączenie z internetem i uruchom program ponownie.\n\nKliknij OK, aby otworzyć stronę Microsoftu, z której można go pobrać.";

    private const uint MB_OKCANCEL = 0x1, MB_ICONERROR = 0x10, MB_ICONINFORMATION = 0x40, MB_SETFOREGROUND = 0x10000;
    private const int IDOK = 1;

    [DllImport("WebView2Loader.dll", CharSet = CharSet.Unicode)]
    private static extern int GetAvailableCoreWebView2BrowserVersionString(string? folder, out IntPtr version);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int MessageBox(IntPtr owner, string text, string caption, uint type);

    [DllImport("kernel32.dll")]
    private static extern ushort GetUserDefaultUILanguage();

    /// <summary>True, gdy składnik jest (albo właśnie został zainstalowany) i można otworzyć okno.</summary>
    public static bool Ensure()
    {
#if WIN7
        return true; // okno rysuje Electron 22 z folderu „okno”
#else
        if (IsInstalled()) return true;
        UseWindowsLanguage();
        const string title = "PDF Reader by Paker";
        if (MessageBox(IntPtr.Zero, Lang.T(MissingText), title, MB_OKCANCEL | MB_ICONINFORMATION | MB_SETFOREGROUND) != IDOK)
            return false;
        try { Install(); } catch { }
        if (IsInstalled()) return true;
        if (MessageBox(IntPtr.Zero, Lang.T(FailedText), title, MB_OKCANCEL | MB_ICONERROR | MB_SETFOREGROUND) == IDOK)
            try { Platform.OpenUrl(PageUrl); } catch { }
        return false;
#endif
    }

    private static bool IsInstalled()
    {
        try
        {
            // to samo pytanie zadaje potem Photino
            int hr = GetAvailableCoreWebView2BrowserVersionString(null, out IntPtr version);
            if (version != IntPtr.Zero) Marshal.FreeCoTaskMem(version);
            return hr == 0;
        }
        catch (Exception ex) when (ex is DllNotFoundException or EntryPointNotFoundException or BadImageFormatException)
        {
            return InRegistry(RegistryHive.LocalMachine, RegistryView.Registry32) || InRegistry(RegistryHive.CurrentUser, RegistryView.Default);
        }
    }

    private static bool InRegistry(RegistryHive hive, RegistryView view)
    {
        try
        {
            using var root = RegistryKey.OpenBaseKey(hive, view);
            using var key = root.OpenSubKey(@"Software\" + ClientKey);
            return key?.GetValue("pv") is string { Length: > 0 } pv && pv != "0.0.0.0";
        }
        catch { return false; }
    }

    /// <summary>Instalator Microsoftu (ok. 2 MB) z folderu tymczasowego; sam pokazuje postęp i nie wymaga administratora.</summary>
    private static void Install()
    {
        string dir =
#if WIN7
            Directory.CreateDirectory(Path.Combine(Path.GetTempPath(), "PakerReader-webview2-" + Guid.NewGuid().ToString("N"))).FullName;
#else
            Directory.CreateTempSubdirectory("PakerReader-webview2-").FullName;
#endif
        try
        {
            string file = Path.Combine(dir, "MicrosoftEdgeWebview2Setup.exe");
            using (var http = new HttpClient { Timeout = TimeSpan.FromMinutes(5) })
            using (var src = http.GetStreamAsync(BootstrapperUrl).GetAwaiter().GetResult())
            using (var dst = File.Create(file))
                src.CopyTo(dst);
            using var p = Process.Start(new ProcessStartInfo(file, "/install") { UseShellExecute = true, WorkingDirectory = dir });
            p?.WaitForExit();
        }
        finally
        {
            try { Directory.Delete(dir, true); } catch { }
        }
    }

    /// <summary>Program działa bez danych kulturowych .NET, a ustawień interfejsu jeszcze nie ma – pytamy Windows.</summary>
    private static void UseWindowsLanguage() => Lang.Set((GetUserDefaultUILanguage() & 0x3FF) switch
    {
        0x15 => "pl", 0x07 => "de", 0x0C => "fr", 0x0A => "es", 0x10 => "it", 0x16 => "pt", 0x13 => "nl",
        0x05 => "cs", 0x1B => "sk", 0x22 => "uk", 0x19 => "ru", 0x1F => "tr", 0x04 => "zh", _ => "en",
    });
}
