$h='D:\Macro\Claude\2026-12-19 - Web KKDK\02_kiem_thu\host'
Set-Content "$h\log.txt" -Value '' -Encoding utf8
$exe='C:\Program Files (x86)\Bentley\MicroStation V8i (SELECTseries)\MicroStation\ustation.exe'
$cmd="`"$exe`" -wugCadas `"-wsMS_ADDINPATH=D:/Macro/Claude/2026-12-19 - Web KKDK/02_kiem_thu/host/;`" -wsMS_DGNAPPS=KkdkKiem `"$h\khoi_dong.dgn`""
$mine=(Invoke-CimMethod Win32_Process -MethodName Create -Arguments @{CommandLine=$cmd}).ProcessId
for($i=0;$i -lt 90;$i++){ Start-Sleep 1; if((Get-Content "$h\log.txt" -Raw) -match 'DONE'){break}; if(-not (Get-Process -Id $mine -ErrorAction SilentlyContinue)){"tien trinh da thoat";break} }
Get-Content "$h\log.txt" -Encoding UTF8
if(Get-Process -Id $mine -ErrorAction SilentlyContinue){ Stop-Process -Id $mine -Confirm:$false }
