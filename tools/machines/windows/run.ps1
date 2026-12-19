# Jarvis' SSH key may only run this script (see install.ps1): it runs one script from commands\ by name.
# The phone sends "<command> <argument as base64>", so the argument is never parsed as code.
$parts = @("$env:SSH_ORIGINAL_COMMAND".Trim() -split '\s+' | Where-Object { $_ })
$cmd = if ($parts.Count -gt 0) { $parts[0] } else { '' }
$b64 = if ($parts.Count -gt 1) { $parts[1] } else { '' }
if ($parts.Count -gt 2 -or $cmd -cnotmatch '^[a-z0-9-]+$' -or $b64 -notmatch '^[A-Za-z0-9+/=]*$') {
  "That command isn't allowed."; exit
}
$dir = Join-Path $PSScriptRoot 'commands'
if ($cmd -eq 'list') { Get-ChildItem $dir -Filter *.ps1 | Where-Object { $_.BaseName -notlike '_*' } | ForEach-Object { $_.BaseName }; exit }
$file = Join-Path $dir "$cmd.ps1"
if (-not (Test-Path $file)) { "This machine has no command called $($cmd -replace '-', ' ')."; exit }
$arg = ''
if ($b64) { try { $arg = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($b64)) } catch { } }
& $file $arg
