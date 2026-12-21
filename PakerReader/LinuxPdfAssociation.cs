using System.ComponentModel;
using System.Diagnostics;
using System.Text;

namespace PakerReader;

internal static class LinuxPdfAssociation
{
    internal const string InstalledId = "io.github.jkusa87art.PakerReader.desktop";
    internal const string PortableId = "io.github.jkusa87art.PakerReader.Portable.desktop";

    // Desktop Entry Exec has two escaping layers, plus percent field codes.
    // env is the executable GIO validates; the filename with percent codes is
    // a separate argument, so GIO expands literal %% before launching it.
    internal static string DesktopEntry(string executable)
    {
        if (!Path.IsPathFullyQualified(executable) || executable.Any(char.IsControl))
            throw new IOException("Invalid executable path");
        string quoted = executable.Replace("\\", "\\\\").Replace("\"", "\\\"")
            .Replace("$", "\\$").Replace("\x60", "\\\x60").Replace("%", "%%");
        quoted = quoted.Replace("\\", "\\\\");
        return "[Desktop Entry]\nType=Application\nName=PDF Reader by Paker\nName[pl]=Czytnik PDF by Paker\n"
            + "Exec=/usr/bin/env -- \"" + quoted + "\" %f\nTerminal=false\nCategories=Office;Viewer;\nMimeType=application/pdf;\n";
    }

    internal static bool SetDefault()
    {
        string? appImage = Environment.GetEnvironmentVariable("APPIMAGE");
        string? exe = !string.IsNullOrEmpty(appImage) ? appImage : Environment.ProcessPath;
        string? data = Environment.GetEnvironmentVariable("XDG_DATA_HOME");
        if (string.IsNullOrEmpty(data) || !Path.IsPathFullyQualified(data))
            data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".local", "share");
        if (string.IsNullOrEmpty(exe) || !File.Exists(exe) || !Path.IsPathFullyQualified(data))
            return false;
        string installedDesktop = "/usr/share/applications/" + InstalledId;
        bool installed = string.IsNullOrEmpty(appImage) &&
            exe == "/opt/pdf-reader-by-paker/PakerReader" && File.Exists(installedDesktop);
        return Configure(exe, data, installed, Run);
    }

    internal static bool Configure(string executable, string data, bool installed,
        Func<string, string[], (int code, string output)> run)
    {
        string id = installed ? InstalledId : PortableId;
        if (!installed)
        {
            string dir = Path.Combine(data, "applications");
            Directory.CreateDirectory(dir);
            string dest = Path.Combine(dir, id);
            string temp = Path.Combine(dir, "." + Guid.NewGuid().ToString("N") + ".desktop");
            try
            {
                File.WriteAllText(temp, DesktopEntry(executable), new UTF8Encoding(false));
                File.Move(temp, dest, true);
            }
            finally { if (File.Exists(temp)) File.Delete(temp); }

            // Optional desktop cache refresh. xdg-mime can work without this utility.
            try { run("update-desktop-database", new[] { dir }); } catch { }
        }
        // Cinnamon and other GLib desktops resolve associations via GIO.
        // Set through GIO first: some xdg-mime versions write a list in a
        // different location or report success for an unlaunchable entry.
        bool gioAvailable = true;
        try
        {
            if (run("gio", new[] { "mime", "application/pdf", id }).code != 0) return false;
        }
        catch (Win32Exception ex) when (ex.NativeErrorCode == 2) { gioAvailable = false; }

        bool XdgMatches()
        {
            var query = run("xdg-mime", new[] { "query", "default", "application/pdf" });
            return query.code == 0 && query.output.Trim() == id;
        }
        if (!gioAvailable || !XdgMatches())
        {
            if (run("xdg-mime", new[] { "default", id, "application/pdf" }).code != 0) return false;
            if (!XdgMatches()) return false;
        }
        if (!gioAvailable) return true;
        var gioQuery = run("gio", new[] { "mime", "application/pdf" });
        string first = gioQuery.output.Split('\n')[0].Trim();
        return gioQuery.code == 0 && first.StartsWith("Default application for ", StringComparison.Ordinal)
            && first.EndsWith(": " + id, StringComparison.Ordinal);
    }

    internal static (int, string) Run(string command, string[] args)
    {
        var psi = new ProcessStartInfo(command) { UseShellExecute = false, RedirectStandardOutput = true, RedirectStandardError = true };
        psi.Environment["LC_ALL"] = "C";
        foreach (string arg in args) psi.ArgumentList.Add(arg);
        using var p = Process.Start(psi) ?? throw new IOException("Cannot start desktop utility");
        var output = p.StandardOutput.ReadToEndAsync();
        var error = p.StandardError.ReadToEndAsync();
        if (!p.WaitForExit(5000))
        {
            try { p.Kill(true); } catch { }
            throw new IOException("Desktop utility timed out");
        }
        if (!Task.WaitAll(new Task[] { output, error }, 1000))
            throw new IOException("Desktop utility output timed out");
        return (p.ExitCode, output.Result);
    }
}
