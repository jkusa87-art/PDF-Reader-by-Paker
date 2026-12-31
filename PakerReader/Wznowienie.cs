using System.Diagnostics;
using System.Text.Json.Nodes;

namespace PakerReader;

/// <summary>
/// Standard aktualizacji rodziny Paker (w programach na Electronie: desktop/wznowienie.js). Menedżer albo instalator prosi otwarty program,
/// żeby zapisał pracę i się zamknął; po aktualizacji program otwiera się z tymi samymi dokumentami. Wspólny plik programów PDF.
///   &lt;program&gt;.gotowy            – program działa i rozumie prośbę
///   &lt;program&gt;-&lt;cokolwiek&gt;.zamknij – prośba; program kasuje ją, gdy teraz nie może się zamknąć (wtedy nikt go nie zabija)
///   &lt;prośba&gt;.&lt;numer procesu&gt;    – to okno zapisało pracę i czeka na pozostałe okna tego samego programu
/// </summary>
internal static class Wznowienie
{
    private static readonly string Id = Path.GetFileNameWithoutExtension(Environment.ProcessPath ?? "program");
    private static readonly DateTime Started = DateTime.UtcNow;
    private static readonly HashSet<string> Refused = new();
    private static FileSystemWatcher? _watcher;
    private static int _busy;

    private static string Folder => Environment.GetEnvironmentVariable("PAKER_WZNOWIENIE") is { Length: > 0 } test ? test
        : OperatingSystem.IsWindows() ? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "Paker", "aktualizacja") : "";
    private static string Ready => Path.Combine(Folder, Id + ".gotowy");

    /// <summary>save: zapisz pracę (false = teraz nie można zamknąć); discard: inne okno odmówiło; close: zamknij to okno.</summary>
    public static void Listen(Func<Task<bool>> save, Action discard, Action close)
    {
        if (Folder.Length == 0 || _watcher != null) return;
        try
        {
            Directory.CreateDirectory(Folder);
            foreach (var old in Directory.GetFiles(Folder, Id + "-*.zamknij.*")) if (File.GetLastWriteTimeUtc(old) < DateTime.UtcNow.AddMinutes(-2)) Drop(old);
            _watcher = new FileSystemWatcher(Folder, Id + "-*.zamknij") { NotifyFilter = NotifyFilters.FileName | NotifyFilters.LastWrite };
            _watcher.Created += (_, _) => _ = Check(save, discard, close);
            _watcher.EnableRaisingEvents = true;
            File.WriteAllText(Ready, Environment.ProcessId.ToString());
        }
        catch { /* brak dostępu: aktualizacja działa jak dawniej */ }
    }

    /// <summary>Koniec programu: ostatnie okno zabiera znak gotowości.</summary>
    public static void Stop()
    {
        if (_watcher == null) return;
        try { _watcher.Dispose(); if (Others().Count == 0) Drop(Ready); } catch { }
    }

    private static async Task Check(Func<Task<bool>> save, Action discard, Action close)
    {
        if (Interlocked.Exchange(ref _busy, 1) == 1) return;
        try
        {
            var request = Directory.GetFiles(Folder, Id + "-*.zamknij").FirstOrDefault(f =>
                f.EndsWith(".zamknij") && !Refused.Contains(f) && File.GetLastWriteTimeUtc(f) >= Started.AddSeconds(-1) && File.GetLastWriteTimeUtc(f) > DateTime.UtcNow.AddMinutes(-2));
            if (request == null) return;
            bool ok = false;
            try { ok = await save().WaitAsync(TimeSpan.FromSeconds(18)); } catch { }
            string mark = request + "." + Environment.ProcessId;
            if (ok)
            {
                File.WriteAllText(mark, "");
                for (var until = Stopwatch.StartNew(); until.Elapsed.TotalSeconds < 18; await Task.Delay(120))
                {
                    if (Others().All(p => File.Exists(request + "." + p))) { Drop(Ready); close(); return; }
                    if (!File.Exists(request)) break; // inne okno odmówiło
                }
            }
            Refused.Add(request); Drop(request); Drop(mark); discard();
        }
        catch { try { discard(); } catch { } }
        finally { Interlocked.Exchange(ref _busy, 0); }
    }

    /// <summary>Inne działające okna tego samego programu.</summary>
    private static List<int> Others()
    {
        var list = new List<int>();
        foreach (var p in Process.GetProcessesByName(Path.GetFileNameWithoutExtension(Environment.ProcessPath ?? "")))
            using (p)
                try { if (p.Id != Environment.ProcessId && string.Equals(p.MainModule?.FileName, Environment.ProcessPath, StringComparison.OrdinalIgnoreCase)) list.Add(p.Id); }
                catch { /* konto innego użytkownika albo właśnie się kończy */ }
        return list;
    }

    private static void Drop(string f) { try { File.Delete(f); } catch { } }

    // ───────── zapamiętana praca: folder na każde okno, w nim stan.json i zmienione dokumenty ─────────

    private static string Kept => Path.Combine(AppSettings.Dir, "Wznowienie");

    /// <summary>Zapisuje stan okna. Dokumenty (blob → bajty) trafiają do plików obok. Zwraca folder.</summary>
    public static string Write(JsonObject state, Func<string, byte[]> blob)
    {
        string name = Guid.NewGuid().ToString("N"), tmp = Path.Combine(Kept, "." + name);
        Directory.CreateDirectory(tmp);
        int n = 0;
        foreach (var d in state["docs"]!.AsArray())
            if ((string?)d!["blob"] is { } id) { string f = n++ + ".pdf"; File.WriteAllBytes(Path.Combine(tmp, f), blob(id)); d["file"] = f; d.AsObject().Remove("blob"); }
        File.WriteAllText(Path.Combine(tmp, "stan.json"), state.ToJsonString());
        string dir = Path.Combine(Kept, name);
        Directory.Move(tmp, dir);
        return dir;
    }

    /// <summary>Foldery czekające na otwarcie: niczyje albo po oknie, którego już nie ma.</summary>
    public static List<string> Waiting()
    {
        var list = new List<string>();
        if (!Directory.Exists(Kept)) return list;
        var alive = Others();
        foreach (var d in Directory.GetDirectories(Kept).OrderBy(Directory.GetCreationTimeUtc))
        {
            var part = Path.GetFileName(d).Split('.');
            if (part[0].Length != 32 || (part.Length > 1 && int.TryParse(part[1], out var pid) && (pid == Environment.ProcessId || alive.Contains(pid)))) continue;
            // samo położenie w niezmienionych plikach po dobie nikomu się nie przyda, a niezapisane zmiany czekają zawsze
            if (Directory.GetFiles(d, "*.pdf").Length == 0 && Directory.GetLastWriteTimeUtc(d) < DateTime.UtcNow.AddDays(-1)) { Remove(d); continue; }
            list.Add(d);
        }
        return list;
    }

    /// <summary>Zajmuje folder dla tego okna, żeby drugie go nie otworzyło. null = ktoś był szybszy.</summary>
    public static (string dir, JsonObject state)? Claim(string dir)
    {
        try
        {
            string mine = Path.Combine(Kept, Path.GetFileName(dir).Split('.')[0] + "." + Environment.ProcessId);
            Directory.Move(dir, mine);
            return (mine, JsonNode.Parse(File.ReadAllText(Path.Combine(mine, "stan.json")))!.AsObject());
        }
        catch { return null; }
    }

    public static void Remove(string? dir) { try { if (dir != null) Directory.Delete(dir, true); } catch { } }
}
