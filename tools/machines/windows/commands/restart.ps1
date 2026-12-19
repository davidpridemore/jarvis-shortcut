# right away, or after the delay in minutes I give ("restart in 10 minutes"); see _power.ps1
param([string]$Arg = '')
& (Join-Path $PSScriptRoot '_power.ps1') r $Arg
