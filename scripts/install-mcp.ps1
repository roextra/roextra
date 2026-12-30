# Register the local RoExtra bridge for this Windows user and Chromium extension.
param([Parameter(Mandatory)][string]$ExtensionId)
$ErrorActionPreference = 'Stop'
$node = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
if ($node -match '[^ -~]|[%!]') { throw 'Choose a Node installation with a plain ASCII path.' }
$version = & $node -p 'process.versions.node'
if ($LASTEXITCODE -or $version -notmatch '^(\d+)\.' -or [int]$Matches[1] -lt 20) { throw 'Install Node.js 20 or newer. Nothing changed.' }
if ($ExtensionId -cnotmatch '\A[a-p]{32}\z') {
    $file = Join-Path $ExtensionId 'manifest.json'
    if (!(Test-Path -LiteralPath $file -PathType Leaf)) { throw 'Supply an extension ID or a folder containing manifest.json. Nothing changed.' }
    # Chromium uses the public key when present, otherwise the absolute UTF-16 path with its real upper and lower case. It does not follow links.
    $key = (Get-Content -Raw -LiteralPath $file -Encoding UTF8 | ConvertFrom-Json).key
    $code = "const [, path, key] = process.argv, real = require('fs').realpathSync.native(path), own = real.toLowerCase() === path.toLowerCase() ? real : path; " +
        "require('crypto').createHash('sha256').update(key ? Buffer.from(key, 'base64') : Buffer.from(own, 'utf16le')).digest('hex').slice(0, 32).replace(/./g, (c) => 'abcdefghijklmnop'[parseInt(c, 16)])"
    $ExtensionId = & $node -p $code (Get-Item -LiteralPath $file).DirectoryName $key
    if ($LASTEXITCODE -or $ExtensionId -cnotmatch '\A[a-p]{32}\z') { throw "Cannot work out the extension ID of $file. Nothing changed." }
}
$dir = Join-Path $env:LOCALAPPDATA 'Roxtra\MCP'
$hostName = 'com.roxtra.roles'
# Check every registration before copying files.
$keys = @(
    "HKCU:\Software\Google\Chrome\NativeMessagingHosts\$hostName"
    "HKCU:\Software\Chromium\NativeMessagingHosts\$hostName"
    "HKCU:\Software\Vivaldi\NativeMessagingHosts\$hostName"
    "HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\$hostName"
)
$manifest = Join-Path $dir 'native-host.json'
$origin = "chrome-extension://$ExtensionId/"
foreach ($key in $keys) {
    if ((Test-Path -LiteralPath $key) -and (Get-Item -LiteralPath $key).GetValue('') -ne $manifest) {
        throw "Another RoExtra host is already registered in $key. Nothing changed."
    }
}
if (Test-Path -LiteralPath $manifest) {
    $allowed = (Get-Content -Raw -LiteralPath $manifest -Encoding UTF8 | ConvertFrom-Json).allowed_origins
    if (@($allowed).Count -ne 1 -or $allowed[0] -cne $origin) {
        throw "The installed helper belongs to a different extension ($allowed). To move it to this one, delete $manifest first. Nothing changed."
    }
}
# mcp.mjs imports the area tools (tools/) and the Open Cloud helpers (oc/); tweetnacl seals experience secrets.
$files = @('agent.mjs', 'mcp.mjs') + @(Get-ChildItem -LiteralPath (Join-Path $PSScriptRoot 'tools'), (Join-Path $PSScriptRoot 'oc') -Filter *.mjs | ForEach-Object { (Split-Path -Leaf $_.DirectoryName) + '\' + $_.Name })
$nacl = Join-Path $PSScriptRoot '..\node_modules\tweetnacl'
if (!(Test-Path -LiteralPath (Join-Path $nacl 'nacl-fast.js'))) { throw 'Run npm ci first: tweetnacl is missing.' }
foreach ($file in $files) {
    & $node --check (Join-Path $PSScriptRoot $file)
    if ($LASTEXITCODE) { throw "Cannot install $file." }
}
[IO.Directory]::CreateDirectory($dir) | Out-Null
foreach ($file in $files) {
    $target = Join-Path $dir $file
    [IO.Directory]::CreateDirectory((Split-Path -Parent $target)) | Out-Null
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination $target
}
$naclTarget = Join-Path $dir 'node_modules\tweetnacl'
[IO.Directory]::CreateDirectory($naclTarget) | Out-Null
Copy-Item -Path (Join-Path $nacl '*') -Destination $naclTarget -Recurse -Force
$launcher = Join-Path $dir 'roles.cmd'
$command = '@"' + $node + '" "%~dp0mcp.mjs" --native "%~1"'
[IO.File]::WriteAllText($launcher, $command + "`r`n", [Text.Encoding]::ASCII)
$config = @{
    name = $hostName
    description = 'RoExtra local MCP bridge'
    type = 'stdio'
    path = $launcher
    allowed_origins = @($origin)
} | ConvertTo-Json
[IO.File]::WriteAllText($manifest, $config, [Text.UTF8Encoding]::new($false))
foreach ($key in $keys) {
    if (!(Test-Path -LiteralPath $key)) { New-Item -Path $key -Force | Out-Null }
    Set-Item -LiteralPath $key -Value $manifest
}
Write-Output "Installed for extension $ExtensionId." (Join-Path $dir 'mcp.mjs')
