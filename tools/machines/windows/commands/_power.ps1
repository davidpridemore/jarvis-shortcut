# Shared by shutdown and restart: _power.ps1 s|r "<argument>". The argument's last line is a delay in minutes
# (digits); none means right away (5 seconds, so this answer still reaches the phone). "cancel shutdown" stops a delay.
param([string]$Mode = 's', [string]$Arg = '')
$what = if ($Mode -eq 'r') { 'Restarting' } else { 'Shutting down' }
$last = @($Arg -split "`n" | ForEach-Object { $_.Trim() } | Where-Object { $_ })
$mins = 0
if ($last) { $d = $last[-1] -replace '\D', ''; if ($d) { $mins = [math]::Min([int64]$d, 10080) } }
$secs = if ($mins -gt 0) { $mins * 60 } else { 5 }
shutdown.exe "/$Mode" /t $secs /c "Jarvis: $($what.ToLower())" 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) { "I couldn't do that on $($env:COMPUTERNAME.ToLower())."; exit }
if ($mins -eq 0) { "$what now." }
else { "$what in $mins $(if ($mins -eq 1) { 'minute' } else { 'minutes' }). Say cancel shutdown to stop it." }
