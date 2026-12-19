shutdown.exe /a 2>$null | Out-Null
if ($LASTEXITCODE -eq 0) { 'Cancelled.' } else { "There's no shutdown or restart to cancel." }
