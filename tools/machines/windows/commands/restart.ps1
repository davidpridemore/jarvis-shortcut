# a minute's delay so "cancel shutdown" can still stop it
shutdown.exe /r /t 60 /c "Jarvis: restarting in one minute" 2>$null | Out-Null
if ($LASTEXITCODE -eq 0) { 'Restarting in one minute. Say cancel shutdown to stop it.' }
else { "I couldn't restart this machine." }
