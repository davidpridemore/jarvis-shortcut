# Saves one photo or video that the phone sends as the input (stdin) into the photos folder.
# The argument is the file's name from the phone; the folder is PHOTOS_DIR in ..\photos.env (default Pictures\Jarvis).
param([string]$Name = '')
$cfg = Join-Path (Split-Path $PSScriptRoot) 'photos.env'
$dest = $null
if (Test-Path $cfg) { $dest = (Get-Content $cfg | Where-Object { $_ -like 'PHOTOS_DIR=*' } | Select-Object -Last 1) -replace '^PHOTOS_DIR=', '' }
if (-not $dest) { $dest = Join-Path $env:USERPROFILE 'Pictures\Jarvis' }
try { New-Item -ItemType Directory -Force $dest -ErrorAction Stop | Out-Null } catch { "I can't create the photos folder on this machine."; exit }
$Name = [IO.Path]::GetFileName($Name) -replace '[^A-Za-z0-9._ -]', '_' -replace '^\.+', ''
if (-not $Name) { $Name = 'photo-' + (Get-Date -Format 'yyyyMMdd-HHmmss') }
$tmp = Join-Path $dest ('.incoming.' + [guid]::NewGuid().ToString('N'))
$in = [Console]::OpenStandardInput(); $out = [IO.File]::Create($tmp)
try { $in.CopyTo($out) } finally { $out.Close() }
if ((Get-Item $tmp).Length -eq 0) { Remove-Item $tmp; 'No photo arrived.'; exit }
if (-not [IO.Path]::HasExtension($Name)) {
  $b = New-Object byte[] 12; $f = [IO.File]::OpenRead($tmp); [void]$f.Read($b, 0, 12); $f.Close()
  $brand = [Text.Encoding]::ASCII.GetString($b, 4, 8)
  if ($b[0] -eq 0xFF -and $b[1] -eq 0xD8) { $Name += '.jpg' }
  elseif ($b[0] -eq 0x89 -and $b[1] -eq 0x50) { $Name += '.png' }
  elseif ($brand -match '^ftyp(heic|heix|mif1|hevc)') { $Name += '.heic' }
  elseif ($brand -match '^ftypqt') { $Name += '.mov' }
  elseif ($brand -match '^ftyp') { $Name += '.mp4' }
}
$base = [IO.Path]::GetFileNameWithoutExtension($Name); $ext = [IO.Path]::GetExtension($Name)
$final = Join-Path $dest $Name; $i = 1
while (Test-Path $final) { $final = Join-Path $dest "$base-$i$ext"; $i++ }
Move-Item $tmp $final
