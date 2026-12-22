# Tao file chung chi tu ky cho server-https.mjs. Chi ghi ra file, khong cai vao kho chung chi cua Windows.
# Vi du: .\tao-chung-chi.ps1 -Ip 192.168.1.7 -Password <mat-khau-file>
param(
  [Parameter(Mandatory)][string]$Ip,
  [Parameter(Mandatory)][string]$Password,
  [string]$Out = "$PSScriptRoot\kkdk.pfx"
)
$ErrorActionPreference = 'Stop'
$rsa = New-Object Security.Cryptography.RSACng 2048
$request = New-Object Security.Cryptography.X509Certificates.CertificateRequest("CN=KKDK $Ip", $rsa, 'SHA256', [Security.Cryptography.RSASignaturePadding]::Pkcs1)
$names = New-Object Security.Cryptography.X509Certificates.SubjectAlternativeNameBuilder
$names.AddIpAddress([Net.IPAddress]::Parse($Ip))
$names.AddDnsName('localhost')
$request.CertificateExtensions.Add($names.Build())
$cert = $request.CreateSelfSigned([DateTimeOffset]::Now.AddDays(-1), [DateTimeOffset]::Now.AddDays(365))
[IO.File]::WriteAllBytes($Out, $cert.Export('Pfx', $Password))
"Da tao $Out (han 1 nam). Dien thoai se canh bao 'khong tin cay' vi day la chung chi tu ky."
