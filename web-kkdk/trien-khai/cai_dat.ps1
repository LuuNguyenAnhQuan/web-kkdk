# CÀI WEB KÊ KHAI LÊN MÁY CHỦ WINDOWS. Chạy PowerShell quyền quản trị, ngay trong thư mục bộ cài.
# Chạy lại file này để cập nhật phiên bản mới: dữ liệu và tài khoản được giữ nguyên.
# Ví dụ: .\cai_dat.ps1 -TenMien kekhai.tendonvi.vn -SaoLuu D:\sao-luu-kkdk
param(
    [Parameter(Mandatory)][string]$TenMien,      # tên miền đã trỏ về máy chủ này
    [Parameter(Mandatory)][string]$SaoLuu,       # thư mục sao lưu, nên ở ổ đĩa khác
    [string]$Caddy = 'C:\caddy\caddy.exe',       # tải từ https://caddyserver.com/download
    [string]$ThuMuc = 'C:\kkdk',
    [string]$MayChuSql = '.\SQLEXPRESS',
    [string]$ChuyenTu = '',                      # tên CSDL cũ trên cùng SQL Server, để chép dữ liệu (lần cài đầu)
    [string]$KhoaGoogle = ''                     # khoá Google Map Tiles cho ảnh vệ tinh
)
$ErrorActionPreference = 'Stop'
$goi = $PSScriptRoot
$duLieu = Join-Path $ThuMuc 'du-lieu'
$log = Join-Path $ThuMuc 'log'

function Write-Buoc($t) { Write-Host "`n== $t" -ForegroundColor Cyan }
function Test-Loi($viec, $max = 0) { if ($LASTEXITCODE -gt $max) { throw "$viec lỗi (mã $LASTEXITCODE)." } }
function Invoke-Sql($file) { sqlcmd -S $MayChuSql -E -C -b -f 65001 -i $file; Test-Loi "SQL $file" }

Write-Buoc 'Kiểm tra máy chủ'
$toi = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
if (-not $toi.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'Hãy mở PowerShell bằng "Run as administrator".' }
foreach ($lenh in 'dotnet', 'node', 'npm.cmd', 'sqlcmd') {
    if (-not (Get-Command $lenh -ErrorAction SilentlyContinue)) { throw "Chưa cài $lenh (xem HUONG_DAN_CAI_DAT.md)." }
}
if (-not (Test-Path $Caddy)) { throw "Không thấy Caddy tại $Caddy." }
if ($TenMien -notmatch '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$') { throw 'Tên miền chỉ ghi dạng kekhai.tendonvi.vn, chữ thường, không có https://.' }
$dotnet = (Get-Command dotnet).Source
$node = (Get-Command node).Source

Write-Buoc 'Dừng bản đang chạy (nếu có)'
Get-ScheduledTask -TaskName 'KKDK-Backend', 'KKDK-Web' -ErrorAction SilentlyContinue | Stop-ScheduledTask
Get-CimInstance Win32_Process | Where-Object {
    $_.ProcessId -ne $PID -and ($_.CommandLine -like "*$ThuMuc\backend\*" -or $_.CommandLine -like "*$ThuMuc\web\*" -or $_.CommandLine -like "*$ThuMuc\chay_*")
} | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Get-Service 'KKDK-Caddy' -ErrorAction SilentlyContinue | Stop-Service

Write-Buoc 'Tạo thư mục và khoá quyền'
# Chỉ quản trị và hệ thống được sửa. Tài khoản chạy web (LOCAL SERVICE) chỉ đọc, trừ dữ liệu và nhật ký.
New-Item -ItemType Directory -Force $ThuMuc, $duLieu, $log, "$ThuMuc\caddy", $SaoLuu | Out-Null
icacls $ThuMuc /inheritance:r /grant:r '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-18:(OI)(CI)F' '*S-1-5-19:(OI)(CI)RX' | Out-Null; Test-Loi 'Đặt quyền thư mục'
icacls $duLieu /grant '*S-1-5-19:(OI)(CI)M' | Out-Null; Test-Loi 'Đặt quyền dữ liệu'
icacls $log /grant '*S-1-5-19:(OI)(CI)M' | Out-Null; Test-Loi 'Đặt quyền nhật ký'
icacls $SaoLuu /inheritance:r /grant:r '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-18:(OI)(CI)F' | Out-Null; Test-Loi 'Đặt quyền sao lưu'

Write-Buoc 'Tạo cơ sở dữ liệu'
Invoke-Sql "$goi\database\01_tao_csdl.sql"
$tam = Join-Path $env:TEMP 'kkdk_cai_dat.sql'
$quyen = [IO.File]::ReadAllText("$goi\database\03_tai_khoan_chay_web.sql").Replace('TENMAY\kkdkweb', 'NT AUTHORITY\LOCAL SERVICE').Replace("LIKE N'TENMAY\%'", "IS NULL")
[IO.File]::WriteAllText($tam, $quyen, (New-Object Text.UTF8Encoding $true))
Invoke-Sql $tam
if ($ChuyenTu) {
    if ($ChuyenTu -notmatch '^\w+$') { throw 'Tên CSDL cũ không hợp lệ.' }
    $chuyen = [IO.File]::ReadAllText("$goi\database\02_chuyen_du_lieu.sql").Replace("N'kkdk_test'", "N'$ChuyenTu'")
    [IO.File]::WriteAllText($tam, $chuyen, (New-Object Text.UTF8Encoding $true))
    Invoke-Sql $tam
}
Remove-Item $tam

Write-Buoc 'Build backend'
dotnet publish "$goi\backend\KkdkServer" -c Release -o "$ThuMuc\backend"; Test-Loi 'Build backend'
robocopy "$goi\public" "$ThuMuc\public" /MIR /NFL /NDL /NJH /NJS | Out-Null; Test-Loi 'Chép public' 7

Write-Buoc 'Build giao diện (tải thư viện, mất vài phút)'
robocopy "$goi\web" "$ThuMuc\web" /E /XD node_modules .next /NFL /NDL /NJH /NJS | Out-Null; Test-Loi 'Chép giao diện' 7
Push-Location "$ThuMuc\web"
try {
    $env:NEXT_TELEMETRY_DISABLED = '1'
    if ($KhoaGoogle) { $env:NEXT_PUBLIC_GOOGLE_TILES_KEY = $KhoaGoogle }
    npm.cmd ci; Test-Loi 'Tải thư viện'
    npm.cmd run build; Test-Loi 'Build giao diện'
}
finally { Pop-Location }
New-Item -ItemType Directory -Force "$ThuMuc\web\.next\cache" | Out-Null
icacls "$ThuMuc\web\.next\cache" /grant '*S-1-5-19:(OI)(CI)M' | Out-Null; Test-Loi 'Đặt quyền bộ đệm'

$ketNoi = "Server=$MayChuSql;Database=kkdk;Integrated Security=True;TrustServerCertificate=True"
$moiTruong = @{ KKDK_DB = $ketNoi; KKDK_DATA = $duLieu; KKDK_PUBLIC = "$ThuMuc\public"; KKDK_HTTPS = '1'; KKDK_PROXY = '1'; KKDK_ORIGIN = "https://$TenMien" }

$soTaiKhoan = [int](sqlcmd -S $MayChuSql -E -C -b -h -1 -W -d kkdk -Q 'SET NOCOUNT ON; SELECT COUNT(*) FROM users')
if ($soTaiKhoan -eq 0) {
    Write-Buoc 'Tạo tài khoản quản trị đầu tiên'
    $ten = Read-Host 'Tên đăng nhập (chữ thường, số, ít nhất 3 ký tự)'
    if ($ten -cnotmatch '^[a-z0-9_.]{3,64}$') { throw 'Tên đăng nhập không hợp lệ.' }
    $mk = Read-Host 'Mật khẩu (ít nhất 10 ký tự, có chữ và số, không có 123456)' -AsSecureString
    $ro = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($mk))
    if ($ro.Length -lt 10 -or $ro -notmatch '\p{L}' -or $ro -notmatch '\d' -or $ro -match 'password|matkhau|123456|654321|qwerty|111111' -or $ro -like "*$ten*") { throw 'Mật khẩu chưa đủ mạnh.' }
    foreach ($k in $moiTruong.Keys) { Set-Item "env:$k" $moiTruong[$k] }
    $env:KKDK_ADMIN_USER = $ten; $env:KKDK_ADMIN_PASS = $ro
    $tienTrinh = Start-Process $dotnet -ArgumentList "`"$ThuMuc\backend\KkdkServer.dll`"" -PassThru -NoNewWindow
    try {
        foreach ($lan in 1..60) {
            Start-Sleep -Seconds 1
            $soTaiKhoan = [int](sqlcmd -S $MayChuSql -E -C -b -h -1 -W -d kkdk -Q 'SET NOCOUNT ON; SELECT COUNT(*) FROM users')
            if ($soTaiKhoan -gt 0 -or $tienTrinh.HasExited) { break }
        }
    }
    finally {
        if (-not $tienTrinh.HasExited) { Stop-Process -Id $tienTrinh.Id -Force }
        Remove-Item env:KKDK_ADMIN_USER, env:KKDK_ADMIN_PASS
        $ro = $null
    }
    if ($soTaiKhoan -eq 0) { throw 'Chưa tạo được tài khoản. Xem lỗi backend ở trên.' }
}

Write-Buoc 'Cho backend và giao diện tự chạy khi bật máy'
# Vòng lặp tự chạy lại khi lỗi, kể cả lúc SQL Server khởi động chậm hơn.
$dong = $moiTruong.GetEnumerator() | ForEach-Object { "`$env:$($_.Key) = '$($_.Value)'" }
$chayBackend = @($dong) + "while (`$true) { & '$dotnet' '$ThuMuc\backend\KkdkServer.dll' *>> '$log\backend.log'; Start-Sleep -Seconds 10 }"
$chayWeb = @(
    "`$env:NEXT_TELEMETRY_DISABLED = '1'"
    "Set-Location '$ThuMuc\web'"
    "while (`$true) { & '$node' '$ThuMuc\web\node_modules\next\dist\bin\next' start -H 127.0.0.1 -p 3000 *>> '$log\web.log'; Start-Sleep -Seconds 10 }"
)
$chayBackend | Set-Content "$ThuMuc\chay_backend.ps1" -Encoding UTF8
$chayWeb | Set-Content "$ThuMuc\chay_web.ps1" -Encoding UTF8

$caiDat = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
$taiKhoanWeb = New-ScheduledTaskPrincipal -UserId 'NT AUTHORITY\LOCALSERVICE' -LogonType ServiceAccount
foreach ($cap in @(@('KKDK-Backend', 'chay_backend.ps1'), @('KKDK-Web', 'chay_web.ps1'))) {
    $viec = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$ThuMuc\$($cap[1])`""
    Register-ScheduledTask -TaskName $cap[0] -Action $viec -Trigger (New-ScheduledTaskTrigger -AtStartup) -Principal $taiKhoanWeb -Settings $caiDat -Force | Out-Null
    Start-ScheduledTask -TaskName $cap[0]
}

Write-Buoc 'HTTPS (Caddy) và tường lửa'
Copy-Item $Caddy "$ThuMuc\caddy\caddy.exe" -Force
$mauLog = "$log\caddy.log".Replace('\', '/')
@"
$TenMien {
    encode gzip
    header {
        Strict-Transport-Security "max-age=31536000"
        -Server
    }
    # File ban do lon di thang vao backend (kiem tra dang nhap truoc khi nhan).
    @bando path /api/maps/*
    handle @bando {
        request_body {
            max_size 140MB
        }
        reverse_proxy 127.0.0.1:8080 {
            header_up X-Real-IP {remote_host}
        }
    }
    handle {
        request_body {
            max_size 10MB
        }
        reverse_proxy 127.0.0.1:3000 {
            header_up X-Real-IP {remote_host}
        }
    }
    log {
        output file $mauLog
    }
}
"@ | Set-Content "$ThuMuc\Caddyfile" -Encoding Ascii
& "$ThuMuc\caddy\caddy.exe" validate --config "$ThuMuc\Caddyfile" --adapter caddyfile; Test-Loi 'Cấu hình Caddy'
if (-not (Get-Service 'KKDK-Caddy' -ErrorAction SilentlyContinue)) {
    New-Service -Name 'KKDK-Caddy' -StartupType Automatic -BinaryPathName "`"$ThuMuc\caddy\caddy.exe`" run --config `"$ThuMuc\Caddyfile`" --adapter caddyfile" | Out-Null
}
Start-Service 'KKDK-Caddy'
if (-not (Get-NetFirewallRule -DisplayName 'KKDK HTTPS' -ErrorAction SilentlyContinue)) {
    New-NetFirewallRule -DisplayName 'KKDK HTTPS' -Direction Inbound -Protocol TCP -LocalPort 80, 443 -Action Allow | Out-Null
}

Write-Buoc 'Sao lưu hằng đêm lúc 23:00'
Copy-Item "$goi\database\sao_luu.ps1" "$ThuMuc\sao_luu.ps1" -Force
$lenhSaoLuu = "& '$ThuMuc\sao_luu.ps1' -DuLieu '$duLieu' -Dich '$SaoLuu' -MayChu '$MayChuSql' *>> '$log\sao_luu.log'"
$viec = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -Command `"$lenhSaoLuu`""
$nguoiCai = New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType S4U -RunLevel Highest
Register-ScheduledTask -TaskName 'KKDK-SaoLuu' -Action $viec -Trigger (New-ScheduledTaskTrigger -Daily -At 23:00) -Principal $nguoiCai -Settings $caiDat -Force | Out-Null

Write-Buoc 'Kiểm tra'
$ma = 0
foreach ($lan in 1..60) {
    Start-Sleep -Seconds 2
    try { Invoke-WebRequest 'http://127.0.0.1:3000/api/me' -UseBasicParsing | Out-Null; $ma = 200 }
    catch { if ($_.Exception.Response) { $ma = [int]$_.Exception.Response.StatusCode } }
    if ($ma -eq 401) { break }
}
if ($ma -ne 401) { throw "Web chưa chạy (mã $ma). Xem $log\backend.log và $log\web.log." }
Write-Host "`nXong. Mở https://$TenMien (cần vài phút để Caddy xin chứng chỉ lần đầu)." -ForegroundColor Green
Write-Host "Hãy chạy thử sao lưu một lần: Start-ScheduledTask KKDK-SaoLuu, rồi xem $log\sao_luu.log."
