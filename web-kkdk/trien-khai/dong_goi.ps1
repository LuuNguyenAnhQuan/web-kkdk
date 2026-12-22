# Đóng gói bộ cài từ mã nguồn hiện tại thành export\kkdk-trien-khai.zip. Chạy trên máy phát triển.
$ErrorActionPreference = 'Stop'
$web = Split-Path $PSScriptRoot                      # web-kkdk
$goc = Split-Path $web                               # thư mục chứa web-kkdk và worksite
$ra = Join-Path $goc 'export\kkdk-trien-khai'

if (Test-Path $ra) { Remove-Item $ra -Recurse -Force }
New-Item -ItemType Directory -Force "$ra\backend" | Out-Null
robocopy "$web\server-cs\KkdkServer" "$ra\backend\KkdkServer" /E /XD bin obj /NFL /NDL /NJH /NJS | Out-Null
robocopy "$web\public" "$ra\public" /E /NFL /NDL /NJH /NJS | Out-Null
robocopy "$web\database" "$ra\database" /E /NFL /NDL /NJH /NJS | Out-Null
robocopy "$goc\worksite" "$ra\web" /E /XD node_modules .next .vscode /XF *.pfx *.cer *.tsbuildinfo .env* server-https.mjs tao-chung-chi.ps1 /NFL /NDL /NJH /NJS | Out-Null
Copy-Item "$PSScriptRoot\cai_dat.ps1", "$PSScriptRoot\HUONG_DAN_CAI_DAT.md" $ra

# Trong bộ cài, backend nằm ở thư mục backend.
$readme = "$ra\database\README.md"
[IO.File]::WriteAllText($readme, [IO.File]::ReadAllText($readme).Replace('..\server-cs\KkdkServer', '..\backend\KkdkServer').Replace('server-cs/KkdkServer', 'backend/KkdkServer'), (New-Object Text.UTF8Encoding $false))

Compress-Archive -Path "$ra\*" -DestinationPath "$ra.zip" -Force
"Đã tạo $ra.zip"
