using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Runtime.Versioning;
using System.Text;

namespace PakerReader;

/// <summary>
/// Ustawienie czytnika jako domyślnego programu do PDF w Windows. Windows nie pozwala programom zrobić tego po cichu,
/// ale zamiast odsyłać do długiej listy w Ustawieniach otwieramy od razu systemowe pytanie „Jak chcesz otworzyć ten plik?”
/// z polem „Zawsze używaj tej aplikacji do otwierania plików .pdf” (to samo, co „Otwórz za pomocą → Wybierz inną aplikację”).
/// </summary>
[SupportedOSPlatform("windows")]
internal static class WindowsDefault
{
    /// <summary>Mały dokument, o który pyta Windows. Po wyborze Windows otwiera go wybranym programem.</summary>
    public static string SamplePath => Path.Combine(AppSettings.Dir, "PDF Reader by Paker.pdf");

    [DllImport("shlwapi.dll", CharSet = CharSet.Unicode)]
    private static extern int AssocQueryString(int flags, int str, string assoc, string? extra, StringBuilder? sb, ref int len);

    /// <summary>Czy dwuklik na pliku PDF otwiera ten program.</summary>
    public static bool IsDefault()
    {
        try
        {
            int len = 1024;
            var sb = new StringBuilder(len);
            return AssocQueryString(0, 2 /* ASSOCSTR_EXECUTABLE */, ".pdf", "open", sb, ref len) == 0
                && string.Equals(sb.ToString(), Environment.ProcessPath, StringComparison.OrdinalIgnoreCase);
        }
        catch { return false; }
    }

    /// <summary>Otwiera pytanie Windows; <paramref name="done"/> dostaje true, gdy program został domyślnym. Przy błędzie – ustawienia Windows.</summary>
    public static void Ask(Action<bool> done)
    {
        Platform.RegisterFileType();
        File.WriteAllBytes(SamplePath, Sample());
        var th = new Thread(() =>
        {
            try
            {
                var type = Type.GetTypeFromProgID("Shell.Application", throwOnError: true)!;
                object shell = Activator.CreateInstance(type)!;
                object folder = Call(shell, "NameSpace", Path.GetDirectoryName(SamplePath)!) ?? throw new IOException();
                object item = Call(folder, "ParseName", Path.GetFileName(SamplePath)) ?? throw new IOException();
                Call(item, "InvokeVerb", "openas");
            }
            catch
            {
                Platform.OpenDefaultAppsSettings();
            }
            // czekanie w wątku STA obsługuje też komunikaty powłoki, bez których okienko by zniknęło
            for (int i = 0; i < 300; i++)
            {
                if (IsDefault()) { done(true); return; }
                Thread.CurrentThread.Join(1000);
            }
        }) { IsBackground = true };
        th.SetApartmentState(ApartmentState.STA);
        th.Start();
    }

    private static object? Call(object o, string method, string arg) =>
        o.GetType().InvokeMember(method, System.Reflection.BindingFlags.InvokeMethod, null, o, new object[] { arg });

    /// <summary>Instalator zaznaczył „Ustaw jako domyślny”: zostawia świeży plik-znacznik obok programu.</summary>
    public static bool AskedByInstaller()
    {
        try
        {
            var f = new FileInfo(Path.Combine(AppContext.BaseDirectory, "ustaw-domyslny.txt"));
            return f.Exists && DateTime.UtcNow - f.LastWriteTimeUtc < TimeSpan.FromMinutes(2) && AppSettings.TakeOnce("defaultAsked", f.LastWriteTimeUtc.Ticks);
        }
        catch { return false; }
    }

    private static byte[] Sample()
    {
        string[] objects =
        {
            "<</Type/Catalog/Pages 2 0 R>>",
            "<</Type/Pages/Kids[3 0 R]/Count 1>>",
            "<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 5 0 R>>>>/Contents 4 0 R>>",
            "",
            "<</Type/Font/Subtype/Type1/BaseFont/Helvetica-Bold>>",
        };
        const string text = "BT /F1 28 Tf 150 440 Td (PDF Reader by Paker) Tj ET";
        objects[3] = $"<</Length {text.Length}>>\nstream\n{text}\nendstream";
        var sb = new StringBuilder("%PDF-1.4\n");
        var at = new List<int>();
        for (int i = 0; i < objects.Length; i++) { at.Add(sb.Length); sb.Append($"{i + 1} 0 obj\n{objects[i]}\nendobj\n"); }
        int xref = sb.Length;
        sb.Append($"xref\n0 {objects.Length + 1}\n0000000000 65535 f \n");
        foreach (int a in at) sb.Append($"{a:D10} 00000 n \n");
        sb.Append($"trailer\n<</Size {objects.Length + 1}/Root 1 0 R>>\nstartxref\n{xref}\n%%EOF\n");
        return Encoding.ASCII.GetBytes(sb.ToString());
    }
}
