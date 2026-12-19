# Argument (last line): play, pause, next, previous or stop; nothing toggles play/pause.
# Uses Windows' media controls (Spotify, browsers, most players), or the keyboard's media keys.
param([string]$Arg = '')
. (Join-Path $PSScriptRoot '_ask-desktop.ps1')
$v = @($Arg -split "`n" | ForEach-Object { $_.Trim() } | Where-Object { $_ })
Invoke-Desktop media $(if ($v) { $v[-1] } else { '' })
