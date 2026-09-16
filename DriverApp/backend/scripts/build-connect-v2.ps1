$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$root = Split-Path $PSScriptRoot -Parent
$evidence = Join-Path $root '.verification/bank-account-route'
$baseline = Join-Path $evidence 'deployed.zip'
$expected = (Get-Content -Raw (Join-Path $evidence 'evidence.json') | ConvertFrom-Json).codeSha256
$actual = [Convert]::ToBase64String([Security.Cryptography.SHA256]::Create().ComputeHash([IO.File]::ReadAllBytes($baseline)))
if ($actual -ne $expected) { throw 'Baseline checksum mismatch' }
$output = Join-Path $root 'dist/connect-v2'
New-Item -ItemType Directory -Force -Path $output | Out-Null
$zip = Join-Path $output 'driver-identity-verification.zip'
if (Test-Path -LiteralPath $zip) { throw 'Preserve previous artifact' }
$source = [IO.Compression.ZipFile]::OpenRead($baseline)
try {
  $target = [IO.Compression.ZipFile]::Open($zip,[IO.Compression.ZipArchiveMode]::Create)
  try {
    foreach($entry in $source.Entries) {
      if($entry.FullName -in @('src/adapters/stripe-connect.js','src/service.js','src/router.js','src/contracts.js','src/stripe/identity-document.js')) { continue }
      $input = $entry.Open(); $destination = $target.CreateEntry($entry.FullName,[IO.Compression.CompressionLevel]::Optimal).Open()
      try { $input.CopyTo($destination) } finally { $input.Dispose(); $destination.Dispose() }
    }
    [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($target,(Join-Path $root 'src/adapters/stripe-connect.js'),'src/adapters/stripe-connect.js',[IO.Compression.CompressionLevel]::Optimal)
    foreach($name in @('src/service.js','src/router.js','src/contracts.js','src/stripe/identity-document.js')) { [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($target,(Join-Path $root $name),$name,[IO.Compression.CompressionLevel]::Optimal) }
  } finally { $target.Dispose() }
} finally { $source.Dispose() }
[xml]$response = Get-Content -Raw (Join-Path $evidence 'template-response.xml')
$template = $response.GetTemplateResponse.GetTemplateResult.TemplateBody
$hash = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant()
$bucket = 'godeluxe048f98d0a48e49a39fdb719ef4f9173f0bce8-dev'
$key = "godeluxe-driver-backend/releases/driver-connect-v2-$hash.zip"
$pattern = '(?ms)(^  DriverApiFunction:.*?^      CodeUri: )[^\r\n]+'
if([regex]::Matches($template,$pattern).Count -ne 1){throw 'Unexpected baseline template'}
$template = [regex]::Replace($template,$pattern,{param($match) $match.Groups[1].Value + "s3://$bucket/$key"})
[IO.File]::WriteAllText((Join-Path $output 'template.yaml'),$template)
@{bucket=$bucket;key=$key;sha256=$hash;baselineSha256=$expected;changedFiles=@('src/adapters/stripe-connect.js','src/service.js','src/router.js','src/contracts.js','src/stripe/identity-document.js')} | ConvertTo-Json | Set-Content -Encoding ascii (Join-Path $output 'manifest.json')
Write-Output "PACKAGE=$zip"
