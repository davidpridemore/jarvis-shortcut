# Prints a screenshot of all screens as base64 JPEG; the phone shows it. A sentence instead if it can't.
. (Join-Path $PSScriptRoot '_ask-desktop.ps1')
Invoke-Desktop screenshot '' 30
