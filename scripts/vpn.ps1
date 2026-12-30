# A VPN location for each WireGuard file in a folder, for "VPN" on RoExtra's Accounts page. Only traffic to Roblox goes into it: the site, the app and Studio.
#   .\scripts\vpn.ps1 -From C:\path\to\folder     Canada.conf becomes the location "Canada". Run it again to add or replace some.
#   .\scripts\vpn.ps1 -Remove                     takes everything away again.
# Needs WireGuard for Windows. Windows asks for administrator rights once; connecting and disconnecting later needs none.
param([string]$From, [switch]$Remove, [string]$User = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value, [string]$Log, [switch]$Check)
$ErrorActionPreference = 'Stop'
# Roblox's own networks (AS22697), and the Amazon block where some game servers run since December 2026.
# shortcut: create.roblox.com, clientsettingscdn.roblox.com and *.rbxcdn.com sit on shared networks and stay outside; send everything (0.0.0.0/1, 128.0.0.0/1) if that ever matters.
$roblox = '128.116.0.0/17, 103.140.28.0/23, 141.193.3.0/24, 205.201.62.0/24, 77.112.0.0/14, 2620:135:6000::/40, 2620:2b:e000::/48'
$dir = Join-Path $env:ProgramFiles 'RoExtra VPN'
$wireguard = Join-Path $env:ProgramFiles 'WireGuard\wireguard.exe'
$task = 'RoExtra VPN'

# Only these lines are taken over. Scripts, DNS and the networks in the file are not.
function Read-Tunnel([string]$file) {
    $has = @{}
    foreach ($line in Get-Content -LiteralPath $file) {
        if ($line -match '^\s*(PrivateKey|Address|MTU|PublicKey|PresharedKey|Endpoint|PersistentKeepalive)\s*=\s*([\w+/=.:,\[\] -]+?)\s*(#.*)?$') {
            if ($has.ContainsKey($Matches[1]) -and $Matches[1] -ne 'Address') { throw "$(Split-Path -Leaf $file) has more than one $($Matches[1]). Nothing changed." }
            $has[$Matches[1]] = if ($has[$Matches[1]]) { $has[$Matches[1]] + ', ' + $Matches[2] } else { $Matches[2] }
        }
    }
    foreach ($need in 'PrivateKey', 'Address', 'PublicKey', 'Endpoint') { if (!$has[$need]) { throw "$(Split-Path -Leaf $file) is no WireGuard file: $need is missing. Nothing changed." } }
    $out = @('[Interface]') + @('PrivateKey', 'Address', 'MTU' | Where-Object { $has[$_] } | ForEach-Object { "$_ = $($has[$_])" }) +
        @('', '[Peer]') + @('PublicKey', 'PresharedKey', 'Endpoint', 'PersistentKeepalive' | Where-Object { $has[$_] } | ForEach-Object { "$_ = $($has[$_])" }) + @("AllowedIPs = $roblox", '')
    $out -join "`r`n"
}
function Get-Name([IO.FileInfo]$file) {
    $name = ($file.BaseName -replace '[^A-Za-z0-9_-]+', '-').Trim('-')
    if ($name -notmatch '\A[A-Za-z0-9_-]{1,28}\z') { throw "Give $($file.Name) a short name, like Canada.conf. Nothing changed." }
    $name
}
function Remove-Tunnel([string]$service) {
    Stop-Service -Name $service -Force -ErrorAction SilentlyContinue
    & sc.exe delete $service | Out-Null
    for ($i = 0; (Get-Service -Name $service -ErrorAction SilentlyContinue) -and $i -lt 40; $i++) { Start-Sleep -Milliseconds 250 }
}
function Invoke-Sc { & sc.exe @args | Out-Null; if ($LASTEXITCODE) { throw "Windows refused: sc $($args[0]) ($LASTEXITCODE)." } }

$made = [ordered]@{}
if (!$Remove) {
    if (!$From -or !(Test-Path -LiteralPath $From -PathType Container)) { throw 'Give the folder with your WireGuard files: -From C:\path\to\folder' }
    $From = (Get-Item -LiteralPath $From).FullName
    foreach ($file in Get-ChildItem -LiteralPath $From -Filter *.conf -File) {
        $name = Get-Name $file
        if ($made.Contains($name)) { throw "Two files would both be called $name. Nothing changed." }
        $made[$name] = Read-Tunnel $file.FullName
    }
    if (!$made.Count) { throw 'No .conf files in that folder. Nothing changed.' }
    if (!$Check -and !(Test-Path -LiteralPath $wireguard)) { throw 'Install WireGuard first: winget install WireGuard.WireGuard' }
}
# Replacing the one in use would send the account that is signed in through your own address for a moment.
if (!$Remove -and (Get-Service -Name 'WireGuardTunnel$rx-*' | Where-Object { $_.Status -ne 'Stopped' })) { throw 'A VPN location is in use. Switch to an account with No VPN first. Nothing changed.' }
if ($Check) { return $made } # for the test: what would be written
if ($User -notmatch '\AS-1-[\d-]+\z') { throw 'Not a Windows user.' }

if (!([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    $Log = [IO.Path]::GetTempFileName()
    $what = if ($Remove) { '-Remove' } else { "-From `"$From`"" }
    $p = Start-Process powershell.exe -Verb RunAs -WindowStyle Hidden -Wait -PassThru -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" $what -User $User -Log `"$Log`""
    Get-Content -LiteralPath $Log; Remove-Item -LiteralPath $Log
    exit $p.ExitCode
}
try {
    if ($Remove) {
        Get-Service -Name 'WireGuardTunnel$rx-*' | ForEach-Object { Remove-Tunnel $_.Name }
        Unregister-ScheduledTask -TaskName $task -Confirm:$false -ErrorAction SilentlyContinue
        if (Test-Path -LiteralPath $dir) { Remove-Item -LiteralPath $dir -Recurse -Force }
        $said = 'The VPN locations are gone.'
    } else {
        # The files hold private keys: only Windows itself and administrators may read them. This comes before the first one is written.
        New-Item -ItemType Directory -Path $dir -Force | Out-Null
        & icacls.exe $dir /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' | Out-Null
        if ($LASTEXITCODE) { throw 'Could not protect the folder. Nothing was added.' }
        foreach ($name in $made.Keys) {
            $service = "WireGuardTunnel`$rx-$name"; $conf = Join-Path $dir "rx-$name.conf"
            Remove-Tunnel $service
            [IO.File]::WriteAllText($conf, $made[$name], [Text.UTF8Encoding]::new($false))
            # What "wireguard /installtunnelservice" makes, except that it would also connect at once: then every location sees the account that is signed in.
            New-Service -Name $service -DisplayName "RoExtra VPN: $name" -BinaryPathName "`"$wireguard`" /tunnelservice `"$conf`"" -StartupType Manual -DependsOn Nsi, TcpIp | Out-Null
            Invoke-Sc sidtype $service unrestricted
            Invoke-Sc failure $service reset= 86400 actions= restart/1000/restart/1000/restart/5000
            # This user may look, start and stop. Never change it: that would be a way to run anything as Windows itself.
            $sd = (& sc.exe sdshow $service | Where-Object { $_ }) -join ''
            if ($sd -notmatch '\AD:') { throw "Windows did not tell who may use $service." }
            $at = $sd.IndexOf('S:'); if ($at -lt 0) { $at = $sd.Length }
            Invoke-Sc sdset $service $sd.Insert($at, "(A;;LCRPWPLO;;;$User)")
        }
        # The location in use connects again when Windows starts, before anybody opens Roblox.
        $last = Join-Path $dir 'last.txt'
        if (!(Test-Path -LiteralPath $last)) { [IO.File]::WriteAllText($last, '') }
        & icacls.exe $last /grant "*${User}:(R,W)" | Out-Null
        $boot = Join-Path $dir 'boot.ps1'
        [IO.File]::WriteAllText($boot, "`$n = Get-Content -LiteralPath '$last' -TotalCount 1`r`nif (`$n -match '\Arx-[A-Za-z0-9_-]{1,28}\z') { Start-Service -Name ('WireGuardTunnel$' + `$n) }`r`n")
        $run = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$boot`""
        Register-ScheduledTask -TaskName $task -Action $run -Trigger (New-ScheduledTaskTrigger -AtStartup) -User 'S-1-5-18' -RunLevel Highest -Force | Out-Null
        $said = "Ready: $($made.Keys -join ', '). Choose one per account on RoExtra's Accounts page. Now delete your copies of the files: they hold private keys."
    }
    if ($Log) { [IO.File]::WriteAllText($Log, $said) } else { $said }
} catch {
    if ($Log) { [IO.File]::WriteAllText($Log, "Failed: $_") } else { throw }
    exit 1
}
