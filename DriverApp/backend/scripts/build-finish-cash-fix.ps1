$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem

$finishBackend = Split-Path $PSScriptRoot -Parent
$finishBasePath = Join-Path $finishBackend 'dist/godeluxe-driver-car-created-at-fix.zip'
$finishOutputPath = Join-Path $finishBackend 'dist/godeluxe-driver-finish-cash-fix.zip'
$finishBaseHash = (Get-FileHash -LiteralPath $finishBasePath -Algorithm SHA256).Hash
if ($finishBaseHash -ne 'D68143F7EA1AE875825FEE996BB604AD29CD0DA60062D4F6C6480758F7FAA4EA') {
  throw 'The Driver API baseline does not match the reviewed deployed package.'
}
if (Test-Path -LiteralPath $finishOutputPath) { throw 'Output already exists. Keep the existing release artifact intact.' }

$finishReplacements = @('src/transaction-plans.js', 'src/financial/cash-completion.js')
$finishSeen = [System.Collections.Generic.HashSet[string]]::new()
$finishInput = [System.IO.Compression.ZipFile]::OpenRead($finishBasePath)
try {
  $finishOutput = [System.IO.Compression.ZipFile]::Open($finishOutputPath, [System.IO.Compression.ZipArchiveMode]::Create)
  try {
    foreach ($finishEntry in $finishInput.Entries) {
      $finishName = $finishEntry.FullName.Replace('\', '/')
      if (-not $finishSeen.Add($finishName)) { throw "Duplicate ZIP entry: $finishName" }
      $finishNewEntry = $finishOutput.CreateEntry($finishName, [System.IO.Compression.CompressionLevel]::Optimal)
      $finishNewEntry.LastWriteTime = $finishEntry.LastWriteTime
      $finishDestination = $finishNewEntry.Open()
      try {
        if ($finishReplacements -contains $finishName) {
          $finishSource = [System.IO.File]::OpenRead((Join-Path $finishBackend $finishName))
        } else {
          $finishSource = $finishEntry.Open()
        }
        try { $finishSource.CopyTo($finishDestination) } finally { $finishSource.Dispose() }
      } finally { $finishDestination.Dispose() }
    }
    foreach ($finishName in $finishReplacements) {
      if ($finishSeen.Contains($finishName)) { continue }
      [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($finishOutput, (Join-Path $finishBackend $finishName), $finishName, [System.IO.Compression.CompressionLevel]::Optimal)
    }
  } finally { $finishOutput.Dispose() }
} finally { $finishInput.Dispose() }

$finishManifest = [ordered]@{
  targetFunction = 'godeluxe-driver-sandbox-DriverApiFunction-eBs5Ai1mr08W'
  baseline = [System.IO.Path]::GetFileName($finishBasePath)
  baselineSha256 = $finishBaseHash
  artifact = [System.IO.Path]::GetFileName($finishOutputPath)
  sha256 = (Get-FileHash -LiteralPath $finishOutputPath -Algorithm SHA256).Hash
  changedOrAdded = $finishReplacements
  purpose = 'Complete pending cash settlement atomically; remove unused location expression value during active trips.'
}
$finishManifest | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $finishBackend 'dist/godeluxe-driver-finish-cash-fix.json') -Encoding UTF8
$finishManifest | ConvertTo-Json -Depth 4
