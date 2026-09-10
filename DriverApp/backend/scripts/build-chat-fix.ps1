$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$chatBackend = Split-Path $PSScriptRoot -Parent
$chatBase = Join-Path $chatBackend '.verification/chat-contract/deployed.zip'
$chatEvidence = Get-Content -LiteralPath (Join-Path $chatBackend '.verification/chat-contract/evidence.json') -Raw | ConvertFrom-Json
$chatOutput = Join-Path $chatBackend 'dist/godeluxe-driver-chat-fix.zip'
$chatEntryName = 'src/adapters/appsync-publisher.js'
if ((Get-FileHash -LiteralPath $chatBase -Algorithm SHA256).Hash -ne $chatEvidence.codeSha256) { throw 'Baseline hash mismatch.' }
if (Test-Path -LiteralPath $chatOutput) { throw 'Output exists; preserve the existing artifact.' }
$chatInput = [IO.Compression.ZipFile]::OpenRead($chatBase)
try {
  $chatOriginalEntry = @($chatInput.Entries | Where-Object { $_.FullName.Replace('\', '/') -eq $chatEntryName })
  if ($chatOriginalEntry.Count -ne 1) { throw 'Expected one publisher entry.' }
  $chatReader = [IO.StreamReader]::new($chatOriginalEntry[0].Open())
  try { $chatBefore = $chatReader.ReadToEnd().Replace("`r`n", "`n") } finally { $chatReader.Dispose() }
  $chatAfter = [IO.File]::ReadAllText((Join-Path $chatBackend $chatEntryName)).Replace("`r`n", "`n")
  $chatInsertion = @'
      // AppSync generates createdAt/updatedAt. They are response fields, not
      // fields of the passenger API's CreateMessageInput.
      const { id, orderId, senderId, senderRole, content, iv } = message;
      const input = { id, orderId, senderId, senderRole, content, iv };
'@
  $chatOriginal = $chatAfter.Replace($chatInsertion.Replace("`r`n", "`n") + "`n", '').Replace('}`, { input }, { bearerToken });', '}`, { input: message }, { bearerToken });')
  if ($chatOriginal -ne $chatBefore) { throw 'Publisher contains changes beyond the reviewed chat correction.' }
  $chatArchive = [IO.Compression.ZipFile]::Open($chatOutput, [IO.Compression.ZipArchiveMode]::Create)
  try {
    foreach ($chatEntry in $chatInput.Entries) {
      $chatNew = $chatArchive.CreateEntry($chatEntry.FullName, [IO.Compression.CompressionLevel]::Optimal)
      $chatNew.LastWriteTime = $chatEntry.LastWriteTime
      $chatDestination = $chatNew.Open()
      try {
        if ($chatEntry.FullName.Replace('\', '/') -eq $chatEntryName) { $chatSource = [IO.File]::OpenRead((Join-Path $chatBackend $chatEntryName)) }
        else { $chatSource = $chatEntry.Open() }
        try { $chatSource.CopyTo($chatDestination) } finally { $chatSource.Dispose() }
      } finally { $chatDestination.Dispose() }
    }
  } finally { $chatArchive.Dispose() }
  $chatCheck = [IO.Compression.ZipFile]::OpenRead($chatOutput)
  try {
    if ($chatCheck.Entries.Count -ne $chatInput.Entries.Count) { throw 'ZIP entry count mismatch.' }
    $chatChanged = @()
    foreach ($chatEntry in $chatInput.Entries) {
      $chatOther = $chatCheck.GetEntry($chatEntry.FullName)
      if (-not $chatOther) { throw 'ZIP entry missing.' }
      $chatHasher = [Security.Cryptography.SHA256]::Create()
      $chatLeft = $chatEntry.Open(); $chatRight = $chatOther.Open()
      try {
        if ([Convert]::ToBase64String($chatHasher.ComputeHash($chatLeft)) -ne [Convert]::ToBase64String($chatHasher.ComputeHash($chatRight))) { $chatChanged += $chatEntry.FullName.Replace('\', '/') }
      } finally { $chatLeft.Dispose(); $chatRight.Dispose(); $chatHasher.Dispose() }
    }
    if ($chatChanged.Count -ne 1 -or $chatChanged[0] -ne $chatEntryName) { throw 'Unexpected ZIP differences.' }
    $chatManifest = [ordered]@{
      targetFunction = $chatEvidence.functionName
      baselineSha256 = $chatEvidence.codeSha256
      baselineLastModified = $chatEvidence.lastModified
      artifact = [IO.Path]::GetFileName($chatOutput)
      sha256 = (Get-FileHash -LiteralPath $chatOutput -Algorithm SHA256).Hash
      verifiedEntries = $chatCheck.Entries.Count
      changed = $chatChanged
      purpose = 'Match CreateMessageInput; AppSync generates the message creation timestamp.'
    }
    $chatManifest | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $chatBackend 'dist/godeluxe-driver-chat-fix.json') -Encoding UTF8
    $chatManifest | ConvertTo-Json -Depth 4
  } finally { $chatCheck.Dispose() }
} finally { $chatInput.Dispose() }
