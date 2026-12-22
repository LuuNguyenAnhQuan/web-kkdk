# CẢNH BÁO: script XOÁ database kkdk_test rồi tạo lại (database demo cũng tên này). Không đụng database kkdk.
# Chạy: .\chay_test_cs.ps1 -XacNhan
param([switch]$XacNhan)
if (-not $XacNhan) { Write-Host 'Script sẽ XOÁ database kkdk_test. Chạy lại với -XacNhan nếu đồng ý.'; exit 1 }
$ErrorActionPreference = 'Stop'
$web = Split-Path -Parent $PSScriptRoot
$project = Join-Path $web 'server-cs\KkdkServer\KkdkServer.csproj'
$dll = Join-Path (Split-Path -Parent $project) 'bin\Debug\net10.0\KkdkServer.dll'
$testRoot = $env:TEMP
$logOut = Join-Path $testRoot 'cs-server.stdout.log'
$logErr = Join-Path $testRoot 'cs-server.stderr.log'
$variables = @('KKDK_PORT','KKDK_HOST','KKDK_DB','KKDK_ADMIN_USER','KKDK_ADMIN_PASS','KKDK_HTTPS','KKDK_TEST_BASE')
$old = @{}
foreach ($name in $variables) { $old[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') }
$serverProcess = $null
try {
    & dotnet build $project
    if ($LASTEXITCODE -ne 0) { throw 'Build máy chủ thất bại.' }
    Add-Type -AssemblyName System.Data
    $master = 'Server=.\SQLEXPRESS;Database=master;Integrated Security=True;TrustServerCertificate=True;Encrypt=True'
    [System.Data.SqlClient.SqlConnection]::ClearAllPools()
    $sql = New-Object System.Data.SqlClient.SqlConnection($master)
    try {
        $sql.Open()
        $command = $sql.CreateCommand()
        $command.CommandText = @'
IF DB_ID(N'kkdk_test') IS NOT NULL
BEGIN
    ALTER DATABASE [kkdk_test] SET SINGLE_USER WITH ROLLBACK IMMEDIATE;
    DROP DATABASE [kkdk_test];
END;
CREATE DATABASE [kkdk_test];
'@
        $null = $command.ExecuteNonQuery()
        $command.Dispose()
    } finally {
        $sql.Dispose()
        [System.Data.SqlClient.SqlConnection]::ClearAllPools()
    }
    $env:KKDK_DB = 'Server=.\SQLEXPRESS;Database=kkdk_test;Integrated Security=True;TrustServerCertificate=True;Encrypt=True'
    $env:KKDK_HOST = '127.0.0.1'
    $env:KKDK_PORT = '0'
    $env:KKDK_ADMIN_USER = 'admin_test'
    $env:KKDK_ADMIN_PASS = 'MatKhauThu_2026'
    $env:KKDK_HTTPS = '0'
    $serverProcess = Start-Process -FilePath (Get-Command dotnet).Source -ArgumentList ('"' + $dll + '"') -WorkingDirectory (Split-Path -Parent $project) -RedirectStandardOutput $logOut -RedirectStandardError $logErr -WindowStyle Hidden -PassThru
    $base = $null
    for ($i = 0; $i -lt 120; $i++) {
        $serverProcess.Refresh()
        if ($serverProcess.HasExited) { throw "Máy chủ thoát. Xem $logErr và $logOut" }
        $log = Get-Content -LiteralPath $logOut -Raw -ErrorAction SilentlyContinue
        if ($log -match 'Now listening on: (http://127\.0\.0\.1:[0-9]+)') {
            $base = $Matches[1]
            break
        }
        Start-Sleep -Milliseconds 500
    }
    if (!$base) { throw 'Máy chủ chưa sẵn sàng sau 60 giây.' }
    $env:KKDK_TEST_BASE = $base
    & node (Join-Path $PSScriptRoot 'test_api.mjs')
    if ($LASTEXITCODE -ne 0) { throw 'Kiểm thử API thất bại.' }
} finally {
    if ($serverProcess) {
        $serverProcess.Refresh()
        if (!$serverProcess.HasExited) { $serverProcess.Kill(); $serverProcess.WaitForExit() }
        $serverProcess.Dispose()
    }
    foreach ($name in $variables) { [Environment]::SetEnvironmentVariable($name, $old[$name], 'Process') }
}
