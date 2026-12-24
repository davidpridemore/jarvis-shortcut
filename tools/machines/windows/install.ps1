# Lets Jarvis run a few commands on this Windows PC over SSH. Run in PowerShell as administrator:
#   powershell -ExecutionPolicy Bypass -File install.ps1 "ssh-ed25519 AAAA... (the public key from the Shortcuts app)"
# It turns on Windows' own OpenSSH Server, reachable only from your Tailscale devices.
#Requires -RunAsAdministrator
param([Parameter(Mandatory = $true)][string]$Key)
$ErrorActionPreference = 'Stop'
if ($Key -notmatch '^ssh-(ed25519|rsa) [A-Za-z0-9+/=]+') { throw 'That does not look like an SSH public key (ssh-ed25519 AAAA...).' }
$Key = $Key.Trim()
# SIDs, not names: the groups have other names on German or Spanish Windows
$admins = '*S-1-5-32-544'; $system = '*S-1-5-18'; $users = '*S-1-5-32-545'

# 1. the scripts, writable only by administrators (they run with your rights)
$dest = Join-Path $env:ProgramData 'jarvis'
New-Item -ItemType Directory -Force (Join-Path $dest 'commands') | Out-Null
Copy-Item (Join-Path $PSScriptRoot 'run.ps1'), (Join-Path $PSScriptRoot 'update.ps1') $dest -Force
Copy-Item (Join-Path $PSScriptRoot 'commands\*') (Join-Path $dest 'commands') -Force
icacls $dest /inheritance:r /grant "${admins}:(OI)(CI)F" "${system}:(OI)(CI)F" "${users}:(OI)(CI)RX" | Out-Null
"Scripts copied to $dest"

# 1b. nightly update as a scheduled task: new and changed commands arrive without running this again
$url = try { git -C $PSScriptRoot remote get-url origin } catch { $null }
if ($url -like 'https://*') { Set-Content (Join-Path $dest 'update.env') "REPO_URL=$url" -Encoding ascii }
# only releases signed with this key are used; kept here, so a change on GitHub can't swap it
$signers = Join-Path $dest 'allowed_signers'
if (-not (Test-Path $signers)) { Copy-Item (Join-Path (Split-Path $PSScriptRoot) 'allowed_signers') $signers }
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument ('-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "' + (Join-Path $dest 'update.ps1') + '"')
$trigger = New-ScheduledTaskTrigger -Daily -At 4:17am
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 10)
$principal = New-ScheduledTaskPrincipal -UserId 'S-1-5-18' -LogonType ServiceAccount -RunLevel Highest
Register-ScheduledTask -TaskName 'Jarvis update' -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force | Out-Null
"Updates itself every night at 4:17, or at the next start if the PC was off (log: $(Join-Path $dest 'update.log'))"

# 2. OpenSSH Server, started with Windows
if (-not (Get-Service sshd -ErrorAction SilentlyContinue)) {
  'Installing OpenSSH Server...'
  $cap = Get-WindowsCapability -Online | Where-Object Name -like 'OpenSSH.Server*' | Select-Object -First 1
  try { Add-WindowsCapability -Online -Name $cap.Name | Out-Null }
  catch {
    # Insider builds and some PCs can't download the Windows feature: use Microsoft's own installer instead
    'Windows could not add it, installing it with winget instead...'
    winget install --id Microsoft.OpenSSH.Preview --exact --source winget --accept-package-agreements --accept-source-agreements --silent
    if (-not (Get-Service sshd -ErrorAction SilentlyContinue)) { throw 'OpenSSH Server did not install.' }
  }
}
Set-Service sshd -StartupType Automatic
Start-Service sshd

# 3. firewall: SSH (and Ollama) only from Tailscale addresses, not from your home Wi-Fi
$ts = '100.64.0.0/10'
$ssh = Get-NetFirewallRule -Name 'OpenSSH-Server-In-TCP' -ErrorAction SilentlyContinue
if ($ssh) { $ssh | Set-NetFirewallRule -RemoteAddress $ts } else { New-NetFirewallRule -Name 'OpenSSH-Server-In-TCP' -DisplayName 'OpenSSH Server (Tailscale only)' -Direction Inbound -Protocol TCP -LocalPort 22 -RemoteAddress $ts -Action Allow | Out-Null }
if (-not (Get-NetFirewallRule -DisplayName 'Ollama over Tailscale' -ErrorAction SilentlyContinue)) {
  New-NetFirewallRule -DisplayName 'Ollama over Tailscale' -Direction Inbound -Protocol TCP -LocalPort 11434 -RemoteAddress $ts -Action Allow | Out-Null
}
# When Ollama first ran, "Allow" in Windows' firewall question made rules of its own that let in the whole home network.
# Limit every rule that lets Ollama in, too. (Limited, not removed: without them Windows would ask again.)
function Get-OllamaAllowRule {
  $rules = @(Get-NetFirewallApplicationFilter | Where-Object Program -like '*ollama*' | Get-NetFirewallRule) +
    @(Get-NetFirewallPortFilter | Where-Object { $_.LocalPort -contains '11434' } | Get-NetFirewallRule)
  $rules | Where-Object { $_.Direction -eq 'Inbound' -and $_.Action -eq 'Allow' } | Sort-Object Name -Unique
}
function Test-TailscaleOnly($rule) {
  $from = @(($rule | Get-NetFirewallAddressFilter).RemoteAddress)
  # Windows gives the range back as 100.64.0.0/255.192.0.0
  $from.Count -gt 0 -and -not ($from | Where-Object { $_ -notin $ts, '100.64.0.0/255.192.0.0' })
}
foreach ($r in @(Get-OllamaAllowRule | Where-Object { -not (Test-TailscaleOnly $_) })) {
  try { $r | Set-NetFirewallRule -RemoteAddress $ts; "Limited the firewall rule '$($r.DisplayName)' to Tailscale" } catch { }   # checked below
}
$open = @(Get-OllamaAllowRule | Where-Object { $_.Enabled -eq 'True' -and -not (Test-TailscaleOnly $_) })
if ($open) { Write-Warning "Other devices on your network can still reach Ollama. Change these rules in Windows Defender Firewall: $($open.DisplayName -join ', ')" }
else { 'Firewall: SSH and Ollama open to Tailscale devices only' }

# 4. the key: it may only run run.ps1, nothing else
$me = [Security.Principal.WindowsIdentity]::GetCurrent()
$isAdmin = (New-Object Security.Principal.WindowsPrincipal $me).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
$line = 'command="powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File ' + (Join-Path $dest 'run.ps1') + '",no-port-forwarding,no-agent-forwarding,no-X11-forwarding,no-pty ' + $Key
# administrators log in with C:\ProgramData\ssh\administrators_authorized_keys, not the one in their profile
$file = if ($isAdmin) { Join-Path $env:ProgramData 'ssh\administrators_authorized_keys' } else { Join-Path $HOME '.ssh\authorized_keys' }
New-Item -ItemType Directory -Force (Split-Path $file) | Out-Null
$body = ($Key -split ' ')[1]
$keep = @(if (Test-Path $file) { Get-Content $file | Where-Object { $_ -and $_ -notlike "*$body*" } })
Set-Content -Path $file -Value ($keep + $line) -Encoding ascii
if ($isAdmin) { icacls $file /inheritance:r /grant "${admins}:F" "${system}:F" | Out-Null }
"Key added to $file, limited to run.ps1"

''
"Done. On the phone, this PC's address is: $env:USERNAME@$($env:COMPUTERNAME.ToLower())"
