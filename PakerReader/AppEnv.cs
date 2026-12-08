using System.Runtime.InteropServices;
using System.Text;

namespace PakerReader;

/// <summary>Informacje o środowisku uruchomienia – np. czy program działa jako pakiet MSIX z Microsoft Store.</summary>
internal static class AppEnv
{
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetCurrentPackageFullName(ref int packageFullNameLength, StringBuilder? packageFullName);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetCurrentApplicationUserModelId(ref int length, StringBuilder? id);

    private const int APPMODEL_ERROR_NO_PACKAGE = 15700;
    private const int ERROR_INSUFFICIENT_BUFFER = 122;

    /// <summary>
    /// True, gdy program jest zainstalowany z Microsoft Store (MSIX). Wtedy skojarzenie z PDF zapewnia
    /// manifest pakietu, a aktualizacje – Sklep, więc własny aktualizator i rejestracja w rejestrze są wyłączone.
    /// </summary>
    public static bool IsPackaged { get; } = Detect();

    private static bool Detect()
    {
        if (!OperatingSystem.IsWindows()) return false;
        try
        {
            int len = 0;
            return GetCurrentPackageFullName(ref len, null) != APPMODEL_ERROR_NO_PACKAGE;
        }
        catch { return false; }
    }

    /// <summary>Identyfikator aplikacji pakietu (np. do strony „Aplikacje domyślne”), albo null.</summary>
    public static string? Aumid()
    {
        if (!IsPackaged) return null;
        try
        {
            int len = 0;
            if (GetCurrentApplicationUserModelId(ref len, null) != ERROR_INSUFFICIENT_BUFFER) return null;
            var sb = new StringBuilder(len);
            return GetCurrentApplicationUserModelId(ref len, sb) == 0 ? sb.ToString() : null;
        }
        catch { return null; }
    }
}
