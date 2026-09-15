[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [ValidatePattern('^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$')]
  [string]$ArtifactBucket,
  [ValidatePattern('^s3://[a-z0-9][a-z0-9.-]+/[^\s]+$')]
  [string]$ExistingBackendCodeUri,
  [string]$RatingBaseTemplate,
  [string]$OutputDirectory = 'dist'
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if ($RatingBaseTemplate -and -not $ExistingBackendCodeUri) {
  throw 'Rating-only packaging requires the existing code URI.'
}

$backendRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$distRoot = [IO.Path]::GetFullPath((Join-Path $backendRoot $OutputDirectory))
$buildId = [Guid]::NewGuid().ToString('N')
$stagingRoot = [IO.Path]::GetFullPath((Join-Path $backendRoot ".pkg-$($buildId.Substring(0, 8))"))
$expectedPrefix = $backendRoot.TrimEnd([IO.Path]::DirectorySeparatorChar) + [IO.Path]::DirectorySeparatorChar

if (-not $distRoot.StartsWith($expectedPrefix, [StringComparison]::OrdinalIgnoreCase)) {
  throw 'Refusing to build outside the backend workspace.'
}
if (-not (Test-Path -LiteralPath (Join-Path $backendRoot 'node_modules'))) {
  throw 'backend/node_modules is missing. Run npm ci --omit=dev first.'
}

# Preserve prior release ZIPs and user-created files in dist.
New-Item -ItemType Directory -Path $distRoot -Force | Out-Null
New-Item -ItemType Directory -Path $stagingRoot -Force | Out-Null

Copy-Item -LiteralPath (Join-Path $backendRoot 'src') -Destination $stagingRoot -Recurse
Copy-Item -LiteralPath (Join-Path $backendRoot 'node_modules') -Destination $stagingRoot -Recurse
Copy-Item -LiteralPath (Join-Path $backendRoot 'package.json') -Destination $stagingRoot
Copy-Item -LiteralPath (Join-Path $backendRoot 'package-lock.json') -Destination $stagingRoot

Push-Location $stagingRoot
try {
  if ($RatingBaseTemplate) {
    & node --input-type=module -e "await import('./src/passenger-rating-handler.js')"
    if ($LASTEXITCODE -ne 0) { throw 'Passenger rating handler could not be imported.' }
  }
  & node --input-type=module -e "await import('./src/handler.js'); await import('./src/projectors/realtime.js'); await import('./src/projectors/location.js'); await import('./src/projectors/order-push.js'); await import('./src/projectors/passenger-cancellation.js'); await import('./src/projectors/financial.js'); await import('./src/projectors/financial-reconciliation.js'); await import('./src/projectors/weekly-payouts.js'); await import('./src/projectors/stripe-connect-webhook.js'); console.log('LAMBDA_IMPORTS_OK')"
  if ($LASTEXITCODE -ne 0) { throw 'Packaged Lambda modules could not be imported.' }
} finally {
  Pop-Location
}

Add-Type -AssemblyName System.IO.Compression.FileSystem
Add-Type -AssemblyName System.IO.Compression
$temporaryZip = Join-Path $distRoot "godeluxe-driver-backend-$buildId.tmp.zip"
$archive = [IO.Compression.ZipFile]::Open($temporaryZip, [IO.Compression.ZipArchiveMode]::Create)
try {
  foreach ($file in (Get-ChildItem -LiteralPath $stagingRoot -File -Recurse)) {
    $entryName = $file.FullName.Substring($stagingRoot.Length + 1) -replace '\\', '/'
    [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $file.FullName, $entryName, [IO.Compression.CompressionLevel]::Optimal) | Out-Null
  }
} finally {
  $archive.Dispose()
}

$zipHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $temporaryZip).Hash.ToLowerInvariant()
$shortHash = $zipHash.Substring(0, 16)
$zipName = "godeluxe-driver-backend-$shortHash.zip"
$zipPath = Join-Path $distRoot $zipName
Move-Item -LiteralPath $temporaryZip -Destination $zipPath

$s3Key = "godeluxe-driver-backend/releases/$zipName"
$sourceTemplate = Get-Content -Raw -LiteralPath (Join-Path $backendRoot 'template.yaml')
$localCodeUri = '    CodeUri: .'
$packagedCodeUri = "    CodeUri: s3://$ArtifactBucket/$s3Key"
if (-not $sourceTemplate.Contains($localCodeUri)) {
  throw 'template.yaml does not contain the expected local CodeUri.'
}
$consoleTemplate = $sourceTemplate.Replace($localCodeUri, $packagedCodeUri)
if ($ExistingBackendCodeUri) {
  # Preserve every other function's currently deployed code. Override CodeUri
  # only for the existing DriverApiFunction; resource logical IDs stay intact.
  $consoleTemplate = $sourceTemplate.Replace($localCodeUri, "    CodeUri: $ExistingBackendCodeUri")
  $handlerLine = '      Handler: src/handler.handler'
  if (-not $consoleTemplate.Contains($handlerLine)) { throw 'DriverApiFunction handler was not found.' }
  $consoleTemplate = $consoleTemplate.Replace($handlerLine, "$handlerLine`n      CodeUri: s3://$ArtifactBucket/$s3Key")
}
if ($RatingBaseTemplate) {
  # Preserve the supplied deployed template, including routes and code of all
  # existing functions. Add only the passenger rating resources.
  $baseline = Get-Content -Raw -Encoding UTF8 -LiteralPath $RatingBaseTemplate
  if (-not $baseline.Contains("CodeUri: $ExistingBackendCodeUri")) { throw 'Baseline code URI mismatch.' }
  $parameterBlock = [regex]::Match($sourceTemplate, '(?ms)^  PassengerCognitoIssuer:.*?(?=^  AdminCognitoIssuer:)').Value
  $authBlock = [regex]::Match($sourceTemplate, '(?ms)^          PassengerJwtAuthorizer:.*?(?=^          AdminJwtAuthorizer:)').Value
  $functionBlock = [regex]::Match($sourceTemplate, '(?ms)^  PassengerDriverRatingFunction:.*?(?=^  DriverStripeConnectWebhookFunction:)').Value
  if (-not $parameterBlock -or -not $authBlock -or -not $functionBlock) { throw 'Rating template sections missing.' }
  if ($baseline.Contains('PassengerDriverRatingFunction:')) { throw 'Baseline already contains rating resources.' }
  $functionBlock = $functionBlock.Replace('      Handler: src/passenger-rating-handler.handler', "      Handler: src/passenger-rating-handler.handler`n      CodeUri: s3://$ArtifactBucket/$s3Key")
  $consoleTemplate = $baseline.Replace('  AdminCognitoIssuer:', ($parameterBlock + '  AdminCognitoIssuer:'))
  $consoleTemplate = $consoleTemplate.Replace('          AdminJwtAuthorizer:', ($authBlock + '          AdminJwtAuthorizer:'))
  $consoleTemplate = $consoleTemplate.Replace('  DriverStripeConnectWebhookFunction:', ($functionBlock + '  DriverStripeConnectWebhookFunction:'))
}
$templateName = "godeluxe-driver-backend-console-$shortHash.yaml"
$templatePath = Join-Path $distRoot $templateName
$utf8 = [Text.UTF8Encoding]::new($false)
[IO.File]::WriteAllText($templatePath, $consoleTemplate, $utf8)

$templateHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $templatePath).Hash.ToLowerInvariant()
$zipEntries = [IO.Compression.ZipFile]::OpenRead($zipPath)
try {
  $entryNames = @($zipEntries.Entries | ForEach-Object { $_.FullName })
} finally {
  $zipEntries.Dispose()
}
$forbiddenEntries = @($entryNames | Where-Object {
  $_ -match '\\|(^|/)\.\.(/|$)|^/' -or
  $_ -match '(^|/)(\.env|test|tests|__tests__|coverage)(/|$)' -or
  $_ -match '\.(pem|key|p12|pfx)$'
})
if ($forbiddenEntries.Count -gt 0) {
  throw "Deployment ZIP contains forbidden entries: $($forbiddenEntries -join ', ')"
}
foreach ($requiredEntry in @('package.json', 'package-lock.json', 'src/handler.js')) {
  if ($entryNames -notcontains $requiredEntry) {
    throw "Deployment ZIP is missing $requiredEntry."
  }
}

$manifest = [ordered]@{
  schemaVersion = 1
  environment = 'sandbox'
  awsRegion = 'us-east-1'
  artifactBucket = $ArtifactBucket
  artifactKey = $s3Key
  previousBackendCodeUri = $ExistingBackendCodeUri
  updatedFunctions = $(if ($RatingBaseTemplate) { @('PassengerDriverRatingFunction (new)') } elseif ($ExistingBackendCodeUri) { @('DriverApiFunction') } else { @('All shared-code functions') })
  zip = [ordered]@{
    file = $zipName
    sha256 = $zipHash
    bytes = (Get-Item -LiteralPath $zipPath).Length
    entries = $entryNames.Count
  }
  template = [ordered]@{
    file = $templateName
    sha256 = $templateHash
    bytes = (Get-Item -LiteralPath $templatePath).Length
  }
  guarantees = @(
    'No environment files or credentials are included.',
    'The ZIP imports every Lambda entry point before release.',
    'The template references the content-addressed S3 object.',
    'This build does not contact or modify AWS.'
  )
}
$manifestPath = Join-Path $distRoot "godeluxe-driver-backend-manifest-$shortHash.json"
[IO.File]::WriteAllText($manifestPath, (($manifest | ConvertTo-Json -Depth 8) + "`n"), $utf8)

$resolvedStaging = [IO.Path]::GetFullPath($stagingRoot)
if (-not $resolvedStaging.StartsWith($expectedPrefix, [StringComparison]::OrdinalIgnoreCase) -or
  (Split-Path -Leaf $resolvedStaging) -ne ".pkg-$($buildId.Substring(0, 8))") {
  throw 'Refusing to remove staging outside this release directory.'
}
Remove-Item -LiteralPath $resolvedStaging -Recurse -Force

Write-Output "CONSOLE_ARTIFACTS_OK"
Write-Output "ZIP=$zipPath"
Write-Output "ZIP_SHA256=$zipHash"
Write-Output "S3_KEY=$s3Key"
Write-Output "TEMPLATE=$templatePath"
Write-Output "TEMPLATE_SHA256=$templateHash"
Write-Output "MANIFEST=$manifestPath"
