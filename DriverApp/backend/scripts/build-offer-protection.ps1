$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$offerBackend = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$offerBaseline = Join-Path $offerBackend 'dist/godeluxe-driver-finish-cash-fix.zip'
$offerBaselineHash = (Get-FileHash -LiteralPath $offerBaseline -Algorithm SHA256).Hash
if ($offerBaselineHash -ne '521F951FAEBCE7CE9782377C6F8AB1679DFA5341374F32017DE0A506D31A292E') {
  throw 'Unexpected baseline. Compare the deployed package before rebuilding.'
}
$offerOutputPath = Join-Path $offerBackend 'dist/godeluxe-driver-offer-protection.zip'
if (Test-Path -LiteralPath $offerOutputPath) { throw 'Release already exists; preserve the reviewed artifact.' }
$offerReplacements = @('src/handler.js', 'src/service.js', 'src/push/order-offer.js', 'src/adapters/dynamo-repository.js')
$offerSeen = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
$offerInput = [IO.Compression.ZipFile]::OpenRead($offerBaseline)
try {
  $offerOutput = [IO.Compression.ZipFile]::Open($offerOutputPath, [IO.Compression.ZipArchiveMode]::Create)
  try {
    foreach ($entry in $offerInput.Entries) {
      $entryName = $entry.FullName.Replace('\', '/')
      if (-not $offerSeen.Add($entryName) -or $entryName.Contains('..') -or $entryName.StartsWith('/')) { throw "Invalid ZIP path: $entryName" }
      $destination = $offerOutput.CreateEntry($entryName, [IO.Compression.CompressionLevel]::Optimal).Open()
      try {
        $source = if ($offerReplacements -contains $entryName) { [IO.File]::OpenRead((Join-Path $offerBackend $entryName)) } else { $entry.Open() }
        try { $source.CopyTo($destination) } finally { $source.Dispose() }
      } finally { $destination.Dispose() }
    }
    foreach ($required in ($offerReplacements + @('src/financial/cash-completion.js', 'package.json'))) {
      if (-not $offerSeen.Contains($required)) { throw "Missing required module: $required" }
    }
  } finally { $offerOutput.Dispose() }
} finally { $offerInput.Dispose() }

# Validate the actual uploaded bytes in a fresh extraction, including transitive
# imports. Building from the baseline preserves all unrelated deployed modules.
$offerValidation = Join-Path $offerBackend ('dist/verify-offers-' + [Guid]::NewGuid().ToString('N'))
[IO.Compression.ZipFile]::ExtractToDirectory($offerOutputPath, $offerValidation)
New-Item -ItemType Directory -Path (Join-Path $offerValidation 'test') | Out-Null
foreach ($testFile in @('service.test.js', 'dynamo-repository.test.js', 'order-push.test.js')) {
  Copy-Item -LiteralPath (Join-Path $offerBackend "test/$testFile") -Destination (Join-Path $offerValidation "test/$testFile")
}
Push-Location $offerValidation
try {
  & node --input-type=module -e "await import('./src/handler.js'); await import('./src/projectors/realtime.js'); await import('./src/projectors/location.js'); await import('./src/projectors/order-push.js'); await import('./src/projectors/passenger-cancellation.js'); await import('./src/projectors/financial.js'); await import('./src/projectors/financial-reconciliation.js'); await import('./src/projectors/weekly-payouts.js'); await import('./src/projectors/stripe-connect-webhook.js'); console.log('PACKAGED_LAMBDA_IMPORTS_OK')"
  if ($LASTEXITCODE -ne 0) { throw 'Packaged Lambda import failed.' }
  & node --test --test-reporter=dot test/service.test.js test/dynamo-repository.test.js test/order-push.test.js
  if ($LASTEXITCODE -ne 0) { throw 'Packaged regression tests failed.' }
} finally { Pop-Location }
$manifest = [ordered]@{
  targetFunction = 'godeluxe-driver-sandbox-DriverApiFunction-eBs5Ai1mr08W'
  baseline = [IO.Path]::GetFileName($offerBaseline)
  baselineSha256 = $offerBaselineHash
  artifact = [IO.Path]::GetFileName($offerOutputPath)
  sha256 = (Get-FileHash -LiteralPath $offerOutputPath -Algorithm SHA256).Hash
  entries = $offerSeen.Count
  changedEntries = $offerReplacements
  importsVerified = $true
  packagedRegressionTestsPassed = $true
  deployed = $false
}
$manifest | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $offerBackend 'dist/godeluxe-driver-offer-protection.json') -Encoding UTF8
$offerResolved = [IO.Path]::GetFullPath($offerValidation)
$offerPrefix = [IO.Path]::GetFullPath((Join-Path $offerBackend 'dist')) + [IO.Path]::DirectorySeparatorChar
if (-not $offerResolved.StartsWith($offerPrefix, [StringComparison]::OrdinalIgnoreCase)) { throw 'Invalid validation directory.' }
Remove-Item -LiteralPath $offerResolved -Recurse -Force
$manifest | ConvertTo-Json -Depth 4
