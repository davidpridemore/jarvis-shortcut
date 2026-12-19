# Dot-sourced by lock, sleep, volume, media and screenshot. Those run in the SSH login's background session,
# which has no screen, sound or keyboard, so they hand the job to _desktop.ps1 in your signed-in session:
# a scheduled task "Jarvis desktop" that runs as you, only while you're signed in (locked counts as signed in).
# It's (re)made here on first use, so these commands arrive with the nightly update and need no install step.
function Invoke-Desktop([string]$Action, [string]$Value = '', [int]$Wait = 20) {
  $name = $env:COMPUTERNAME.ToLower()
  # Who is signed in at the screen. Under OpenSSH, CIM can come back empty and USERDOMAIN can be missing or
  # different, which made lock fail on the first phone test: compare only the user-name part, and fall back
  # to the owner of explorer.exe in the console session, then to "query user".
  $console = try { (Get-CimInstance Win32_ComputerSystem -ErrorAction Stop).UserName } catch { $null }
  if (-not $console) {
    $console = try {
      $ex = Get-CimInstance Win32_Process -Filter "Name='explorer.exe'" -ErrorAction Stop | Select-Object -First 1
      if ($ex) { $o = Invoke-CimMethod -InputObject $ex -MethodName GetOwner -ErrorAction Stop; if ($o.User) { "$($o.Domain)\$($o.User)" } }
    } catch { $null }
  }
  if (-not $console) {
    $q = try { (query user 2>$null) -match '^\s*>?\S+\s+console\s' | Select-Object -First 1 } catch { $null }
    if ($q) { $console = "$name\" + (($q -replace '^\s*>?', '') -split '\s+')[0] }
  }
  if (-not $console) { return "Nobody is signed in on $name, so I can't reach its screen or sound." }
  $consoleUser = ($console -split '\\')[-1]
  if ($consoleUser -ne $env:USERNAME) { return "$console is signed in on $name, not $env:USERNAME, so I can't reach its screen or sound." }
  # the task runs as the signed-in account, spelled the way Windows reports it
  $me = $console

  $worker = Join-Path $PSScriptRoot '_desktop.ps1'
  $psArgs = '-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $worker + '"'
  # a headless console: no window flashes up on your screen
  $conhost = Join-Path $env:SystemRoot 'System32\conhost.exe'
  $want = "--headless powershell.exe $psArgs"
  $task = Get-ScheduledTask -TaskName 'Jarvis desktop' -ErrorAction SilentlyContinue
  if (-not $task -or $task.Actions[0].Arguments -ne $want -or $task.Principal.UserId -notlike "*$env:USERNAME") {
    try {
      $a = New-ScheduledTaskAction -Execute $conhost -Argument $want
      $p = New-ScheduledTaskPrincipal -UserId $me -LogonType Interactive -RunLevel Limited
      $s = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 2) -MultipleInstances Parallel
      Register-ScheduledTask -TaskName 'Jarvis desktop' -Action $a -Principal $p -Settings $s -Force -ErrorAction Stop | Out-Null
    } catch { return "I couldn't set up the desktop helper on ${name}: $($_.Exception.Message)" }
  }

  $dir = Join-Path $env:LOCALAPPDATA 'jarvis'
  New-Item -ItemType Directory -Force $dir | Out-Null
  $id = [guid]::NewGuid().ToString('N')
  $result = Join-Path $dir "desktop-$id.txt"
  Set-Content -Path (Join-Path $dir 'desktop-job.txt') -Value "$id $Action $Value" -Encoding ascii
  try { Start-ScheduledTask -TaskName 'Jarvis desktop' -ErrorAction Stop } catch { return "I couldn't start the desktop helper on $name." }
  $until = (Get-Date).AddSeconds($Wait)
  while ((Get-Date) -lt $until) {
    if (Test-Path $result) {
      $t = Get-Content $result -Raw; Remove-Item $result -Force -ErrorAction SilentlyContinue
      return $t
    }
    Start-Sleep -Milliseconds 200
  }
  "$name didn't answer in time."
}
