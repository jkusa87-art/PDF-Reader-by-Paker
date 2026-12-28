param([string]$Setup,[int]$Scale)
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type -TypeDefinition @'
using System; using System.Text; using System.Runtime.InteropServices;
public static class N {
 [DllImport("user32.dll")] public static extern bool SystemParametersInfo(uint a,int b,IntPtr c,uint d);
 [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
 [DllImport("user32.dll")] public static extern uint GetDpiForSystem();
 [DllImport("shell32.dll",CharSet=CharSet.Unicode)] public static extern int SHDefExtractIconW(string f,int i,uint fl,out IntPtr l,out IntPtr s,uint sz);
 [DllImport("shlwapi.dll",CharSet=CharSet.Unicode)] public static extern int AssocQueryStringW(int f,int s,string a,string e,StringBuilder b,ref int n);
 [DllImport("shlwapi.dll",CharSet=CharSet.Unicode)] public static extern int PathParseIconLocationW(StringBuilder b);
 [ComImport,Guid("F04061AC-1659-4a3f-A954-775AA57FC083"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] public interface IH { [PreserveSig] int GetName([MarshalAs(UnmanagedType.LPWStr)] out string s); [PreserveSig] int GetUIName([MarshalAs(UnmanagedType.LPWStr)] out string s); [PreserveSig] int GetIconLocation([MarshalAs(UnmanagedType.LPWStr)] out string s,out int i); }
 [ComImport,Guid("973810ae-9599-4b88-9e4d-6ee98c9552da"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] public interface IE { [PreserveSig] int Next(int c,out IH h,out int f); }
 [DllImport("shell32.dll",CharSet=CharSet.Unicode)] public static extern int SHAssocEnumHandlers(string e,int f,out IE r);
 public static void List(){ IE e; SHAssocEnumHandlers(".pdf",0,out e); IH h; int f; while(e.Next(1,out h,out f)==0&&f==1){ string a,b,c; int i; h.GetName(out a); h.GetUIName(out b); int r=h.GetIconLocation(out c,out i); Console.WriteLine("HANDLER "+b+" | "+a+" | ikona=["+c+"] "+i+" hr="+r.ToString("x")); if(c!=null) foreach(uint s in new uint[]{32,40,48,60,64}){ IntPtr l,m; Console.Write(" "+s+":"+SHDefExtractIconW(c,i,0,out l,out m,s).ToString("x")); } Console.WriteLine(); } }
}
'@
[N]::SetProcessDPIAware()|Out-Null
New-Item -ItemType Directory -Force z|Out-Null
try { Set-DisplayResolution -Width 1920 -Height 1080 -Force } catch { "$_" }
$rel=@{100=0;125=1;150=2}[$Scale]; "SPI: $([N]::SystemParametersInfo(0x9F,$rel,[IntPtr]::Zero,1))"
Start-Sleep 5
Start-Process $Setup '/S' -Wait
[N]::List()
$dir='C:\Program Files\PDF Reader by Paker'
Set-Content "$dir\ustaw-domyslny.txt" '1'
$p=Start-Process "$dir\PakerReader.exe" -PassThru
function Shot($n){ $b=[Windows.Forms.SystemInformation]::VirtualScreen; $m=New-Object Drawing.Bitmap $b.Width,$b.Height; $g=[Drawing.Graphics]::FromImage($m); $g.CopyFromScreen(0,0,0,0,$m.Size); $m.Save("$pwd\z\$n.png") }
Start-Sleep 20; Shot a
[Windows.Forms.SendKeys]::SendWait('{TAB}{ENTER}'); Start-Sleep 12; Shot b
[N]::List()
exit 0
