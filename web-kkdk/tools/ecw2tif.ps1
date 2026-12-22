# Đổi ảnh ECW sang GeoTIFF (LZW, ô 256) kèm bản thu nhỏ .ovr để web KKĐK đọc được. Cần Global Mapper.
#   .\ecw2tif.ps1 -Vao C:\anh\xa.ecw -Ra D:\anh\xa.tif
#   Trên web chọn cả hai file .tif và .ovr.
#   -Vung xmin,ymin,xmax,ymax  (mét VN2000) để chỉ cắt một vùng; bỏ trống thì đổi cả ảnh.
param(
  [Parameter(Mandatory)][string]$Vao,
  [Parameter(Mandatory)][string]$Ra,
  [double[]]$Vung,
  [string]$GlobalMapper = 'C:\Program Files\GlobalMapper25.1_64bit\global_mapper.exe'
)
$ErrorActionPreference = 'Stop'
if (-not (Test-Path -LiteralPath $GlobalMapper)) { throw "Không thấy Global Mapper: $GlobalMapper (chỉ đường bằng -GlobalMapper)." }
$src = (Resolve-Path -LiteralPath $Vao).Path
$dst = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Ra)
if (Test-Path -LiteralPath $dst) { throw "Đã có file $dst, không ghi đè." }
if ($Vung -and $Vung.Count -ne 4) { throw '-Vung cần đúng 4 số: xmin,ymin,xmax,ymax.' }

# Global Mapper không nhúng mức thu nhỏ, nên xuất thêm bản 0,8 m/pixel thành file .ovr đi kèm.
$small = "$dst.nho.tif"
$bounds = ''
if ($Vung) { $bounds = ' GLOBAL_BOUNDS=' + (($Vung | ForEach-Object { $_.ToString([Globalization.CultureInfo]::InvariantCulture) }) -join ',') }
$script = Join-Path $env:TEMP ('ecw2tif_{0}.gms' -f [guid]::NewGuid().ToString('N'))
@"
GLOBAL_MAPPER_SCRIPT VERSION="1.00"
IMPORT FILENAME="$src"
EXPORT_RASTER FILENAME="$dst" TYPE=GEOTIFF$bounds COMPRESSION=LZW TILE_SIZE=256 TILED=YES
EXPORT_RASTER FILENAME="$small" TYPE=GEOTIFF$bounds COMPRESSION=LZW TILE_SIZE=256 TILED=YES SPATIAL_RES=0.8,0.8
"@ | Set-Content -LiteralPath $script -Encoding UTF8
try {
  Start-Process -FilePath $GlobalMapper -ArgumentList "`"$script`"" -Wait
} finally {
  Remove-Item -LiteralPath $script
}
if (-not (Test-Path -LiteralPath $dst)) { throw 'Global Mapper không ghi được file. Mở Global Mapper xem thông báo.' }
if (Test-Path -LiteralPath $small) { Move-Item -LiteralPath $small -Destination "$dst.ovr" }
'Đã ghi {0} ({1:N0} MB)' -f $dst, ((Get-Item -LiteralPath $dst).Length / 1MB)
