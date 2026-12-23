# Prawdziwe pytanie Windows „czym otwierać PDF” wywołane z zainstalowanego programu. Zrzuty trafiają do dziennika.
param([string]$Setup)
$ErrorActionPreference = 'Stop'
Start-Process $Setup '/S' -Wait
$dir = 'C:\Program Files\PDF Reader by Paker'
Set-Content "$dir\ustaw-domyslny.txt" '1' # tak samo robi pole na końcu instalatora
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = '--remote-debugging-port=9333'
$p = Start-Process "$dir\PakerReader.exe" -PassThru
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
function Shot($n) { $b = [Windows.Forms.Screen]::PrimaryScreen.Bounds; $m = New-Object Drawing.Bitmap $b.Width, $b.Height; $g = [Drawing.Graphics]::FromImage($m); $g.CopyFromScreen(0,0,0,0,$m.Size); $s = New-Object Drawing.Bitmap $m, ([int]($b.Width*0.6)), ([int]($b.Height*0.6)); $ms = New-Object IO.MemoryStream; $s.Save($ms, [Drawing.Imaging.ImageFormat]::Jpeg); Write-Host "EKRAN $n $([Convert]::ToBase64String($ms.ToArray()))" }
Start-Sleep 20; Shot podpowiedz
[Windows.Forms.SendKeys]::SendWait('{TAB}{ENTER}')
Start-Sleep 12; Shot pytanie
if (-not (Get-Process OpenWith -ErrorAction SilentlyContinue)) { throw 'Windows nie pokazał pytania o program do PDF' }
'Pytanie Windows: OK'
