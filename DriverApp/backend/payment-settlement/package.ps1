$ErrorActionPreference = 'Stop'
$settlementRoot = $PSScriptRoot
$settlementEvidence = Get-Content -Raw -LiteralPath (Join-Path $settlementRoot '../.verification/future-trip-settlement/evidence.json') | ConvertFrom-Json
$settlementPackages = @()
foreach ($settlementName in @('capture', 'webhook', 'stale')) {
  $settlementFolder = Join-Path $settlementRoot "dist/$settlementName"
  $settlementZip = Join-Path $settlementRoot "dist/$settlementName.zip"
  Compress-Archive -LiteralPath @((Join-Path $settlementFolder 'index.mjs'), (Join-Path $settlementFolder 'index.mjs.map')) -DestinationPath $settlementZip -Force
  $settlementBaseline = $settlementEvidence.functions | Where-Object { $_.name -eq $settlementName }
  $settlementPackages += [ordered]@{
    name = $settlementName
    functionName = $settlementBaseline.functionName
    expectedBaselineCodeSha256 = $settlementBaseline.sha256
    artifact = "$settlementName.zip"
    sha256 = (Get-FileHash -LiteralPath $settlementZip -Algorithm SHA256).Hash
  }
}
$settlementManifest = [ordered]@{
  deployed = $false
  scope = 'New trips only; existing Order stream owns driver wallet movements'
  requiredEnvironment = @{ TRIP_SETTLEMENT_CUTOVER_AT = 'Set one identical future UTC timestamp on all three functions before activation' }
  packages = $settlementPackages
}
$settlementManifest | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath (Join-Path $settlementRoot 'dist/release.json') -Encoding UTF8
$settlementManifest | ConvertTo-Json -Depth 6
