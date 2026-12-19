# Locks the screen (your apps keep running). Runs in your signed-in session, see _ask-desktop.ps1.
. (Join-Path $PSScriptRoot '_ask-desktop.ps1')
Invoke-Desktop lock
