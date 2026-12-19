# Puts the PC to sleep a few seconds after answering. Wake it with "wake" on the media server (Wake-on-LAN).
. (Join-Path $PSScriptRoot '_ask-desktop.ps1')
Invoke-Desktop sleep
