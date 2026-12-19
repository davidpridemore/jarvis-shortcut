# Keeps C:\ProgramData\jarvis up to date with the main branch on GitHub.
# install.ps1 runs it every night (and after a missed night) as a scheduled task named "Jarvis update".
$ErrorActionPreference = 'Stop'
$dest = Join-Path $env:ProgramData 'jarvis'
$src = Join-Path $dest 'src'   # a clone of its own, inside the admin-only folder, so your working copy is never touched
$log = Join-Path $dest 'update.log'
$repo = 'https://github.com/davidpridemore/jarvis-shortcut.git'
$envFile = Join-Path $dest 'update.env'   # REPO_URL=..., written by install.ps1
if (Test-Path $envFile) { $u = (Get-Content $envFile | Where-Object { $_ -like 'REPO_URL=*' } | Select-Object -First 1); if ($u) { $repo = $u.Substring(9) } }

function Write-Log($m) { "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $m" | Add-Content $log }
# git writes notes to stderr; in Windows PowerShell that must not count as an error, only the exit code does
function Invoke-Git { $ErrorActionPreference = 'Continue'; & $git @args 2>&1 | ForEach-Object { Write-Log "$_" }; if ($LASTEXITCODE -ne 0) { throw "git $($args[-3..-1] -join ' ') failed" } }
Set-Content $log "" -Encoding utf8
try {
  $git = (Get-Command git -ErrorAction SilentlyContinue).Source
  if (-not $git) { $git = Join-Path $env:ProgramFiles 'Git\cmd\git.exe' }
  if (-not (Test-Path $git)) { throw 'git not found' }
  $safe = "safe.directory=$($src -replace '\\','/')"
  Write-Log "updating from $repo"
  if (-not (Test-Path (Join-Path $src '.git'))) {
    Invoke-Git clone --quiet --depth 1 --branch main $repo $src
  } else {
    Invoke-Git -c $safe -C $src fetch --quiet --depth 1 origin main
    Invoke-Git -c $safe -C $src reset --quiet --hard FETCH_HEAD
  }
  $from = Join-Path $src 'tools\machines\windows'
  if (-not (Test-Path (Join-Path $from 'run.ps1'))) { throw 'unexpected repo layout, nothing changed' }

  Copy-Item (Join-Path $from 'run.ps1'), (Join-Path $from 'update.ps1') $dest -Force
  Copy-Item (Join-Path $from 'commands\*') (Join-Path $dest 'commands') -Force
  # commands removed from the repo are removed here too
  Get-ChildItem (Join-Path $dest 'commands') -File | Where-Object { -not (Test-Path (Join-Path $from "commands\$($_.Name)")) } | Remove-Item -Force
  Invoke-Git -c $safe -C $src log -1 --format='now at %h %s'
} catch {
  Write-Log "failed: $($_.Exception.Message)"
  exit 1
}
