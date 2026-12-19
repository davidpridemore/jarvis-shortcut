shutdown.exe /a 2>$null | Out-Null
if ($LASTEXITCODE -eq 0) { 'Shutdown cancelled.' } else { "There's no shutdown to cancel." }
