$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$customRoot = Split-Path $PSScriptRoot -Parent
$customEvidence = Join-Path $customRoot '.verification/bank-account-route'
$customBase = Join-Path $customEvidence 'deployed.zip'
if ((Get-FileHash -LiteralPath $customBase -Algorithm SHA256).Hash -ne 'BC8FD972888CE97999655ACFA7E80E23969FBFBD5EED0CDCD6CBAB02B3AD20DF') { throw 'Unexpected deployed baseline' }
$customOutput = Join-Path $customRoot 'dist/custom-registration'
New-Item -ItemType Directory -Force -Path $customOutput | Out-Null
$customZip = Join-Path $customOutput 'driver-custom-registration.zip'
if (Test-Path -LiteralPath $customZip) { throw 'Preserve previous artifact' }
$customFiles = @('src/adapters/stripe-connect.js','src/admin/documents.js','src/config.js','src/contracts.js','src/handler.js','src/router.js','src/service.js','src/transaction-plans.js','src/stripe/driver-verification.js')
$customInput = [IO.Compression.ZipFile]::OpenRead($customBase)
try {
  $archive = [IO.Compression.ZipFile]::Open($customZip, [IO.Compression.ZipArchiveMode]::Create)
  try {
    foreach ($entry in $customInput.Entries) {
      if ($customFiles -contains $entry.FullName) { continue }
      $target = $archive.CreateEntry($entry.FullName, [IO.Compression.CompressionLevel]::Optimal).Open()
      $source = $entry.Open()
      try { $source.CopyTo($target) } finally { $source.Dispose(); $target.Dispose() }
    }
    foreach ($name in $customFiles) { [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,(Join-Path $customRoot $name),$name,[IO.Compression.CompressionLevel]::Optimal) }
  } finally { $archive.Dispose() }
} finally { $customInput.Dispose() }
[xml]$response = Get-Content -Raw (Join-Path $customEvidence 'template-response.xml')
$template = $response.GetTemplateResponse.GetTemplateResult.TemplateBody
$hash = (Get-FileHash -LiteralPath $customZip -Algorithm SHA256).Hash.ToLowerInvariant()
$bucket = 'godeluxe048f98d0a48e49a39fdb719ef4f9173f0bce8-dev'
$key = "godeluxe-driver-backend/releases/driver-custom-registration-$hash.zip"
$pattern = '(?ms)(^  DriverApiFunction:.*?^      CodeUri: )[^\r\n]+'
if ([regex]::Matches($template,$pattern).Count -ne 1) { throw 'Unexpected template' }
$template = [regex]::Replace($template,$pattern,{ param($match) $match.Groups[1].Value + "s3://$bucket/$key`n      Timeout: 28" })
$template = $template.Replace('      Handler: src/handler.handler', '      Handler: src/handler.handler')
$envPattern = '(?ms)(^  DriverApiFunction:.*?^      Environment:\r?\n        Variables:\r?\n)'
$template = [regex]::Replace($template,$envPattern,{ param($match) $match.Groups[1].Value + "          STRIPE_DRIVER_BUSINESS_URL: https://godeluxn.com/`n" })
[IO.File]::WriteAllText((Join-Path $customOutput 'template.yaml'),$template)
@{ bucket=$bucket; key=$key; sha256=$hash; changedFiles=$customFiles } | ConvertTo-Json | Set-Content -Encoding ascii (Join-Path $customOutput 'manifest.json')
Write-Output "CUSTOM_REGISTRATION_PACKAGE=$customZip"
