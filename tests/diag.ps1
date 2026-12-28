param([string]$Setup)
$dir = 'C:\Program Files\PDF Reader by Paker'
$wv = 'C:\Program Files (x86)\Microsoft\EdgeWebView\Application'
$root='HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate'
$g='{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = '--remote-debugging-port=9333'
function State($n){ "--- $n"; foreach($k in "$root\Clients\$g","$root\ClientState\$g"){ $i=Get-ItemProperty $k -EA SilentlyContinue; "$k pv=$($i.pv) loc=$($i.location) ebw=$($i.EBWebView) err=$($i.InstallerError) $($i.LastInstallerError)" }; if(Test-Path $wv){ (Get-ChildItem $wv).Name -join ', '; (Get-ChildItem $wv -Recurse -Filter msedgewebview2.exe).FullName } else {'brak folderu'} }
State start
Get-Process msedgewebview2 -EA SilentlyContinue | Stop-Process -Force
$s=Get-ChildItem $wv -Recurse -Filter setup.exe | Select-Object -First 1
$q=Start-Process $s.FullName '--uninstall --msedgewebview --system-level --verbose-logging --force-uninstall' -PassThru -Wait; "uninstall kod $($q.ExitCode)"
Start-Sleep 5; State 'po odinstalowaniu'
$t=Get-Date; Start-Process $Setup '/S' -Wait; "instalator: $(((Get-Date)-$t).TotalSeconds) s"
State 'po instalatorze'
(Get-ChildItem $dir -Filter *.dll | Where-Object Name -match 'WebView2|Photino').Name -join ', '
$p=Start-Process "$dir\PakerReader.exe" -WorkingDirectory $dir -PassThru
for($i=0;$i -lt 6;$i++){ Start-Sleep 8; $p.Refresh(); "wyszedl=$($p.HasExited) tytul=[$($p.MainWindowTitle)] webview=$((Get-Process msedgewebview2 -EA SilentlyContinue).Count)"; try{ (Invoke-WebRequest http://127.0.0.1:9333/json -TimeoutSec 5).Content }catch{ "$_" } }
Get-Process | Where-Object MainWindowTitle | ForEach-Object { "$($_.Name): $($_.MainWindowTitle)" }
exit 0
