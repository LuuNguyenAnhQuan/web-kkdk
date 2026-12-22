# Sao luu CSDL va tep cua web (ban do, anh dai dien). Chay bang PowerShell quyen quan tri.
# Vi du: .\sao_luu.ps1 -DuLieu D:\kkdk-data -Dich E:\sao-luu-kkdk
param(
    [Parameter(Mandatory)][string]$DuLieu,   # thu muc KKDK_DATA
    [Parameter(Mandatory)][string]$Dich,     # noi cat ban sao, nen o dia khac
    [string]$MayChu = '.\SQLEXPRESS',
    [string]$CoSoDuLieu = 'kkdk'
)
$ErrorActionPreference = 'Stop'
if (-not (Test-Path $DuLieu)) { throw "Khong thay thu muc du lieu: $DuLieu" }
New-Item -ItemType Directory -Force $Dich | Out-Null

# SQL Server ghi vao thu muc sao luu mac dinh cua no (luon co quyen ghi), sau do chep sang $Dich.
$ten = "${CoSoDuLieu}_$(Get-Date -Format yyyyMMdd_HHmm).bak"
$sql = "SET NOCOUNT ON; DECLARE @f nvarchar(400) = CAST(SERVERPROPERTY('InstanceDefaultBackupPath') AS nvarchar(300)) + N'\$ten';" +
       " BACKUP DATABASE [$CoSoDuLieu] TO DISK = @f WITH INIT, CHECKSUM, STATS = 100;" +
       " RESTORE VERIFYONLY FROM DISK = @f WITH CHECKSUM; SELECT @f;"
$ra = sqlcmd -S $MayChu -E -C -b -h -1 -W -Q $sql
if ($LASTEXITCODE) { throw "Sao luu CSDL loi: $ra" }
$bak = ($ra | Where-Object { $_ -like '*.bak' } | Select-Object -Last 1).Trim()
"Da sao luu va kiem tra CSDL: $bak"
try { Copy-Item $bak $Dich -Force; "Da chep sang $Dich" }
catch { Write-Warning "Khong chep duoc file .bak sang $Dich. Hay chay bang quyen quan tri." }

# Chi them va cap nhat tep, khong xoa tep cu trong ban sao.
robocopy $DuLieu (Join-Path $Dich 'tep') /E /R:1 /W:1 /NFL /NDL /NJH /NJS | Out-Null
if ($LASTEXITCODE -ge 8) { throw "Chep tep loi (robocopy $LASTEXITCODE)." }
"Da chep tep vao $(Join-Path $Dich 'tep')"
exit 0
