param(
  [Parameter(Mandatory = $true)][ValidatePattern('^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$')][string]$CutoverAt,
  [switch]$Confirm
)
$ErrorActionPreference = 'Stop'
if (-not $Confirm) { throw 'Pass -Confirm only after reviewing the three named Lambda targets and the release manifest.' }
$root = $PSScriptRoot
$manifest = Get-Content -Raw -LiteralPath (Join-Path $root 'dist/release.json') | ConvertFrom-Json
$release = @{}
foreach ($item in $manifest.packages) { $release[$item.name] = $item }
$expected = @('capture', 'webhook', 'stale')
if (($release.Keys | Sort-Object) -join ',' -ne ($expected | Sort-Object) -join ',') { throw 'Release manifest does not contain exactly capture, webhook and stale.' }
$current = @{}
foreach ($name in $expected) {
  $functionName = $release[$name].functionName
  $configuration = aws lambda get-function-configuration --function-name $functionName --output json | ConvertFrom-Json
  if ($configuration.State -ne 'Active') { throw "$name target is not Active." }
  if ($configuration.Runtime -ne 'nodejs22.x') { throw "$name target runtime changed unexpectedly." }
  if ($configuration.Environment.Variables.GRAPHQL_ENDPOINT -eq $null) { throw "$name target has no GraphQL endpoint." }
  $current[$name] = $configuration
}
$cutoverUtc = [DateTime]::Parse($CutoverAt).ToUniversalTime()
if ($cutoverUtc -le [DateTime]::UtcNow.AddMinutes(2)) { throw 'Cutover must be at least two minutes in the future.' }
foreach ($name in $expected) {
  $zip = Join-Path $root "dist/$name.zip"
  if (-not (Test-Path -LiteralPath $zip)) { throw "Missing artifact $zip" }
  $functionName = $release[$name].functionName
  aws lambda update-function-code --function-name $functionName --zip-file "fileb://$zip" --publish | Out-Null
  $variables = @{}
  foreach ($property in $current[$name].Environment.Variables.PSObject.Properties) { $variables[$property.Name] = [string]$property.Value }
  $variables['TRIP_SETTLEMENT_CUTOVER_AT'] = $CutoverAt
  $environmentJson = @{ Variables = $variables } | ConvertTo-Json -Compress
  $environmentFile = Join-Path $root "dist/$name-environment.json"
  Set-Content -LiteralPath $environmentFile -Value $environmentJson -Encoding UTF8
  aws lambda wait function-updated --function-name $functionName
  aws lambda update-function-configuration --function-name $functionName --environment "file://$environmentFile" | Out-Null
  Remove-Item -LiteralPath $environmentFile -Force
  aws lambda wait function-updated --function-name $functionName
}
Write-Output "Deployed settlement release to $($expected -join ', ') with cutover $CutoverAt."
