# Argument (last line): a number 0-100, up, down, mute, unmute, or nothing to just say the volume.
param([string]$Arg = '')
. (Join-Path $PSScriptRoot '_ask-desktop.ps1')
$v = @($Arg -split "`n" | ForEach-Object { $_.Trim() } | Where-Object { $_ })
Invoke-Desktop volume $(if ($v) { $v[-1] } else { '' })
