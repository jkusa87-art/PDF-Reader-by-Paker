# Instalator uruchomiony przy otwartym programie: program ma sam zapisać pracę i się zamknąć, a potem otworzyć ten sam plik. Wspólny plik programów PDF.
param([string]$Setup, [string]$Key, [string]$Exe, [string]$Title)
$ErrorActionPreference = 'Stop'
$reg = "HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\$Key"; $name = [IO.Path]::GetFileNameWithoutExtension($Exe); $ready = Join-Path $env:ProgramData "Paker\aktualizacja\$name.gotowy"; $file = (Resolve-Path $Setup).Path
function Run-Silent { $p = Start-Process -FilePath $file -ArgumentList '/S' -Wait -PassThru; if ($p.ExitCode -ne 0) { throw "instalator: $($p.ExitCode)" } }
function Wait-Title([string]$text) { for ($i = 0; $i -lt 90; $i++) { Start-Sleep -Milliseconds 500; if (Get-Process -Name $name -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -like "*$text*" }) { return } }; throw "brak okna: $text" }
Run-Silent
$program = Join-Path ([string](Get-ItemProperty $reg).InstallLocation) $Exe
$pdf = Join-Path $env:RUNNER_TEMP 'proba-aktualizacji.pdf'
[IO.File]::WriteAllText($pdf, "%PDF-1.4`n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj`n2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj`n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 400]>>endobj`ntrailer<</Size 4/Root 1 0 R>>`n%%EOF")
$a = Start-Process -FilePath $program -ArgumentList "`"$pdf`"" -PassThru
Wait-Title 'proba-aktualizacji'; if (-not (Test-Path $ready)) { throw 'program nie zgłosił gotowości' }
Run-Silent
if (-not $a.HasExited -or (Test-Path $ready)) { throw 'program nie zamknął się sam' }
Start-Process -FilePath $program; Wait-Title 'proba-aktualizacji'
Get-Process -Name $name -ErrorAction SilentlyContinue | Stop-Process -Force; Start-Sleep 2; Remove-Item $ready -ErrorAction SilentlyContinue
Start-Process -FilePath (Join-Path (Split-Path $program) 'Odinstaluj.exe') -ArgumentList '/S' -Wait
for ($i = 0; $i -lt 40 -and (Test-Path $reg); $i++) { Start-Sleep 1 }; if (Test-Path $reg) { throw 'odinstalowanie' }
Remove-Item (Join-Path $env:LOCALAPPDATA "Paker\$Title\Wznowienie") -Recurse -Force -ErrorAction SilentlyContinue
Write-Host 'Aktualizacja przy otwartym programie: OK'
