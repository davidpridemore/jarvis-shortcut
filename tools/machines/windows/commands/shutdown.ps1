# a minute's delay so "cancel shutdown" can still stop it
shutdown.exe /s /t 60 /c "Jarvis: shutting down in one minute" 2>$null | Out-Null
if ($LASTEXITCODE -eq 0) { 'Shutting down in one minute. Say cancel shutdown to stop it.' }
else { "I couldn't shut this machine down." }
