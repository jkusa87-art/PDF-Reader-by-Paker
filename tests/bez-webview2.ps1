# Komputer bez składnika WebView2 (część Windows 10). Program ma prawo tylko czytać swój folder, jak zwykły użytkownik.
param([string]$Setup)
$ErrorActionPreference = 'Stop'
$dir = 'C:\Program Files\PDF Reader by Paker'
$wv = 'C:\Program Files (x86)\Microsoft\EdgeWebView\Application'
$key = 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'
# ten plik powstaje dopiero, gdy strona w oknie wczyta się i zgłosi programowi „ready”
$stamp = "$env:LOCALAPPDATA\Paker\PDFReader\update-check"

function Stop-All { Get-Process PakerReader, msedgewebview2, MicrosoftEdgeUpdate, MicrosoftEdgeWebview2Setup -ErrorAction SilentlyContinue | Stop-Process -Force; Start-Sleep 3 }
function Remove-Runtime([switch]$KeepKey) {
  Stop-All
  if (Test-Path $wv) { Remove-Item $wv -Recurse -Force }
  if (-not $KeepKey) { Remove-ItemProperty $key pv -ErrorAction SilentlyContinue }
  if (Get-ChildItem $wv -Recurse -Filter msedgewebview2.exe -ErrorAction SilentlyContinue) { throw 'WebView2 nie został usunięty' }
}
function Lock-Dir { icacls $dir /deny "$($env:USERNAME):(OI)(CI)(WD,AD)" /Q | Out-Null }
function Unlock-Dir { icacls $dir /remove:d $env:USERNAME /T /Q | Out-Null }
function Start-Reader { Remove-Item $stamp -ErrorAction SilentlyContinue; Start-Process "$dir\PakerReader.exe" -WorkingDirectory $dir -PassThru }
function Wait-Page($p, $what, $sec = 90) {
  for ($i = 0; $i -lt $sec; $i++) {
    if ($p.HasExited) { throw "${what}: program się zamknął (kod $($p.ExitCode))" }
    if (Test-Path $stamp) { "${what}: OK"; return }
    Start-Sleep 1
  }
  throw "${what}: strona w oknie się nie wczytała"
}

# 1. odtworzenie błędu na wydanej wersji
Invoke-WebRequest https://github.com/jkusa87-art/PDF-Reader-by-Paker/releases/download/v0.11.26/PDFReader-Windows.exe -OutFile old.exe
Start-Process .\old.exe '/S' -Wait
Remove-Runtime; Lock-Dir
$p = Start-Reader
if (-not $p.WaitForExit(60000)) { throw 'Stara wersja nie zamknęła się – to nie ten błąd' }
"Stara wersja bez WebView2 zamyka się sama po $([int]($p.ExitTime - $p.StartTime).TotalMilliseconds) ms, kod $($p.ExitCode)"

# 2. nowy instalator (tak samo po cichu robi Menedżer) dodaje składnik
Unlock-Dir
Start-Process $Setup '/S' -Wait
if (-not (Test-Path "$dir\WebView2Loader.dll")) { Write-Warning 'Brak WebView2Loader.dll obok programu' }
Lock-Dir
Wait-Page (Start-Reader) 'Nowy instalator bez WebView2'

# 3. sam wpis w rejestrze bez plików (po „odchudzaniu” Windows)
Unlock-Dir; Remove-Runtime -KeepKey
Start-Process $Setup '/S' -Wait
Lock-Dir
Wait-Page (Start-Reader) 'Nowy instalator, został sam wpis'

# 4. składnika brakuje dopiero przy starcie: program pyta i sam go instaluje
Remove-Runtime
$p = Start-Reader
$sh = New-Object -ComObject WScript.Shell
for ($i = 0; $i -lt 30 -and -not $p.MainWindowHandle; $i++) { Start-Sleep 1; $p.Refresh() }
if ($p.HasExited) { throw 'Program zamknął się bez pytania' }
$sh.AppActivate($p.Id) | Out-Null; Start-Sleep 1; $sh.SendKeys('{ENTER}')
Wait-Page $p 'Instalacja składnika z programu' 300
Stop-All; Unlock-Dir
