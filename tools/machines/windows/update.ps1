# Keeps C:\ProgramData\jarvis up to date with the signed "machines" tag on GitHub.
# install.ps1 runs it every night (and after a missed night) as a scheduled task named "Jarvis update".
# It only uses a tag signed by a key in C:\ProgramData\jarvis\allowed_signers (made by `npm run release:machines`),
# so a push to GitHub alone, even from a hacked account, changes nothing here.
$ErrorActionPreference = 'Stop'
$dest = Join-Path $env:ProgramData 'jarvis'
$src = Join-Path $dest 'src'   # a clone of its own, inside the admin-only folder, so your working copy is never touched
$log = Join-Path $dest 'update.log'
$signers = Join-Path $dest 'allowed_signers'   # written once by install.ps1, never by this script
$stamp = Join-Path $dest '.update-tagdate'     # date of the last tag used, so an older signed tag can't roll things back
$repo = 'https://github.com/davidpridemore/jarvis-shortcut.git'
$envFile = Join-Path $dest 'update.env'   # REPO_URL=..., written by install.ps1
if (Test-Path $envFile) { $u = (Get-Content $envFile | Where-Object { $_ -like 'REPO_URL=*' } | Select-Object -First 1); if ($u) { $repo = $u.Substring(9) } }

function Write-Log($m) { "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $m" | Add-Content $log }
# git writes notes to stderr; in Windows PowerShell that must not count as an error, only the exit code does
function Invoke-Git { $ErrorActionPreference = 'Continue'; & $git -c "safe.directory=$($src -replace '\\','/')" -C $src @args 2>&1 | ForEach-Object { Write-Log "$_" }; $LASTEXITCODE }
Set-Content $log "" -Encoding utf8
try {
  $git = (Get-Command git -ErrorAction SilentlyContinue).Source
  if (-not $git) { $git = Join-Path $env:ProgramFiles 'Git\cmd\git.exe' }
  if (-not (Test-Path $git)) { throw 'git not found' }
  Write-Log "updating from $repo"
  if (-not ((Test-Path $signers) -and (Get-Item $signers).Length -gt 0)) { throw "no $signers, nothing changed" }
  if (-not (Test-Path (Join-Path $src '.git'))) {
    New-Item -ItemType Directory -Force $src | Out-Null
    if (Invoke-Git init --quiet) { throw 'git init failed' }
    if (Invoke-Git remote add origin $repo) { throw 'git remote add failed' }
  }
  if (Invoke-Git remote set-url origin $repo) { throw 'git remote set-url failed' }
  if (Invoke-Git fetch --quiet --depth 1 --no-tags origin '+refs/tags/machines:refs/tags/machines') {
    Write-Log "couldn't get the machines tag (none made yet, or offline), nothing changed"; exit 0
  }
  if (Invoke-Git -c "gpg.ssh.allowedSignersFile=$($signers -replace '\\','/')" verify-tag machines) {
    throw 'the machines tag is NOT signed by an allowed key, nothing changed'
  }
  $tagdate = [long](& $git -c "safe.directory=$($src -replace '\\','/')" -C $src for-each-ref --format='%(taggerdate:unix)' refs/tags/machines)
  if ((Test-Path $stamp) -and $tagdate -lt [long](Get-Content $stamp)) { throw 'the machines tag is older than the one in use, nothing changed' }
  if (Invoke-Git -c advice.detachedHead=false checkout --quiet --force --detach 'refs/tags/machines^{commit}') { throw 'git checkout failed' }
  if (Invoke-Git clean --quiet -fdx) { throw 'git clean failed' }

  $from = Join-Path $src 'tools\machines\windows'
  if (-not (Test-Path (Join-Path $from 'run.ps1'))) { throw 'unexpected repo layout, nothing changed' }
  Copy-Item (Join-Path $from 'run.ps1'), (Join-Path $from 'update.ps1') $dest -Force
  Copy-Item (Join-Path $from 'commands\*') (Join-Path $dest 'commands') -Force
  # commands removed from the repo are removed here too
  Get-ChildItem (Join-Path $dest 'commands') -File | Where-Object { -not (Test-Path (Join-Path $from "commands\$($_.Name)")) } | Remove-Item -Force
  Set-Content $stamp "$tagdate" -Encoding ascii
  Invoke-Git log -1 --format='now at %h %s' | Out-Null
} catch {
  Write-Log "failed: $($_.Exception.Message)"
  exit 1
}
