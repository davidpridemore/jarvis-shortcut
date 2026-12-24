# Shared by shutdown and restart: _power.ps1 s|r "<argument>". The argument's last line is a delay: minutes ("10",
# "10 minutes") or whole hours ("2 hours"). None, "0" or "now" means right away (5 seconds, so this answer still reaches
# the phone). A delay that can't be read changes nothing, so it can never turn into "right away".
# "cancel shutdown" stops a delay.
param([string]$Mode = 's', [string]$Arg = '')
$what = if ($Mode -eq 'r') { 'Restarting' } else { 'Shutting down' }
$last = @($Arg -split "`n" | ForEach-Object { $_.Trim() } | Where-Object { $_ })
$delay = if ($last) { $last[-1] } else { '' }
if ($delay -eq '' -or $delay -eq 'now') { $mins = 0 }
elseif ($delay -match '^(in\s+)?0*(?<n>[0-9]+)\s*(?<unit>m|min|mins|minute|minutes|minuten|minuto|minutos|h|hour|hours|stunde|stunden|hora|horas)?\.?$') {
  $mins = if ($Matches.n.Length -gt 5) { 10080 } else { [int]$Matches.n }
  if ($Matches.unit -match '^(h|stunde)') { $mins *= 60 }
  $mins = [math]::Min($mins, 10080)   # a week at most
}
else {
  "I didn't understand the delay, so I'm not $(if ($Mode -eq 'r') { 'restarting' } else { 'shutting down' }). Tell me how many minutes."
  exit
}
$secs = if ($mins -gt 0) { $mins * 60 } else { 5 }
shutdown.exe "/$Mode" /t $secs /c "Jarvis: $($what.ToLower())" 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) { "I couldn't do that on $($env:COMPUTERNAME.ToLower())."; exit }
if ($mins -eq 0) { "$what now." }
else { "$what in $mins $(if ($mins -eq 1) { 'minute' } else { 'minutes' }). Say cancel shutdown to stop it." }
