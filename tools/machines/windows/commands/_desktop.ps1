# Runs inside your signed-in Windows session, started by the "Jarvis desktop" scheduled task (see _ask-desktop.ps1).
# SSH logins run in a background session with no screen, speakers or keyboard, so lock, volume, media keys
# and screenshots must happen here. The name starts with "_" so run.ps1 never runs it as a command.
# It reads %LOCALAPPDATA%\jarvis\desktop-job.txt ("<id> <action> <value>") and writes desktop-<id>.txt.
param([string]$Action = '', [string]$Value = '', [string]$Out = '')
$ErrorActionPreference = 'Stop'
$dir = Join-Path $env:LOCALAPPDATA 'jarvis'
if (-not $Action) {
  $job = Join-Path $dir 'desktop-job.txt'
  if (-not (Test-Path $job)) { exit }
  $line = (Get-Content $job -Raw).Trim(); Remove-Item $job -Force
  $id, $Action, $Value = $line -split ' ', 3
  if ($id -notmatch '^[a-f0-9]{32}$') { exit }
  $Out = Join-Path $dir "desktop-$id.txt"
}
if (-not $Value) { $Value = '' }
function Done([string]$t) { if ($Out) { Set-Content -Path "$Out.tmp" -Value $t -Encoding utf8 -NoNewline; Move-Item "$Out.tmp" $Out -Force } else { $t } }

Add-Type -Path (Join-Path $PSScriptRoot '_desktop.cs') -ReferencedAssemblies System.Windows.Forms, System.Drawing

function Test-Locked { [bool](Get-Process LogonUI -ErrorAction SilentlyContinue) }

# Windows' own media controls (the ones in the volume flyout): they know what is playing and whether it's paused
function Get-MediaSession {
  try {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    $script:asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
      $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1
    $null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
    $mgr = Wait-Async ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
    $mgr.GetCurrentSession()
  } catch { $null }
}
function Wait-Async($op, [type]$type) { $t = $script:asTask.MakeGenericMethod($type).Invoke($null, @($op)); [void]$t.Wait(5000); $t.Result }
function Get-Playing($s) {
  try {
    $p = Wait-Async ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
    if ($p.Title -and $p.Artist) { return "$($p.Title) by $($p.Artist)" }
    if ($p.Title) { return $p.Title }
  } catch { }
  ''
}

switch ($Action) {
  'lock' {
    if (Test-Locked) { Done "$($env:COMPUTERNAME.ToLower()) is already locked."; break }
    [void][JarvisWin]::LockWorkStation(); Done 'Locked.'
  }
  'sleep' {
    # answer first, so the phone gets its reply before the network goes down
    Done 'Going to sleep.'
    Start-Sleep -Seconds 4
    [void][JarvisWin]::Suspend()
  }
  'volume' {
    $v = $Value.Trim().ToLower() -replace '%', ''
    $before = [JarvisAudio]::Get()
    if ($v -match '^\d+$') { [JarvisAudio]::Mute($false); [JarvisAudio]::Set([int]$v) }
    elseif ($v -in 'up', 'louder', 'lauter') { [JarvisAudio]::Mute($false); [JarvisAudio]::Set($before + 10) }
    elseif ($v -in 'down', 'quieter', 'leiser') { [JarvisAudio]::Set($before - 10) }
    elseif ($v -in 'mute', 'off', 'aus') { [JarvisAudio]::Mute($true); Done 'Muted.'; break }
    elseif ($v -in 'unmute', 'on', 'an') { [JarvisAudio]::Mute($false) }
    elseif ($v -ne '' -and $v -ne 'get') { Done "I didn't understand that volume."; break }
    $now = [JarvisAudio]::Get()
    if ([JarvisAudio]::Muted()) { Done "The volume is at $now%, but it's muted." } else { Done "The volume is at $now%." }
  }
  'media' {
    $v = $Value.Trim().ToLower()
    $s = Get-MediaSession
    $what = if ($s) { Get-Playing $s } else { '' }
    $app = ''
    if ($s) { $app = ($s.SourceAppUserModelId -replace '\.exe$', '' -replace '^.*[!\\]', '' -replace '_[a-z0-9]{13}$', '') }
    if ($v -in '', 'toggle', 'playpause') { $v = if ($s -and $s.GetPlaybackInfo().PlaybackStatus -eq 'Playing') { 'pause' } else { 'play' } }
    $ok = $false
    if ($s) {
      try {
        $op = switch ($v) {
          'pause' { $s.TryPauseAsync() } 'stop' { $s.TryPauseAsync() } 'play' { $s.TryPlayAsync() }
          'next' { $s.TrySkipNextAsync() } 'previous' { $s.TrySkipPreviousAsync() } default { $null }
        }
        if ($op) { $ok = Wait-Async $op ([bool]) }
      } catch { }
    }
    if (-not $ok) {
      # no media session Windows knows about: press the keyboard's media key instead
      $vk = @{ pause = 0xB3; play = 0xB3; stop = 0xB2; next = 0xB0; previous = 0xB1 }[$v]
      if (-not $vk) { Done "I didn't understand that media command."; break }
      [JarvisWin]::Key([byte]$vk)
      Done $(switch ($v) { 'next' { 'Next track.' } 'previous' { 'Previous track.' } 'stop' { 'Stopped.' } default { 'Pressed play/pause.' } }); break
    }
    $on = if ($what) { ": $what" } elseif ($app) { " in $app" } else { '' }
    Done $(switch ($v) { 'pause' { "Paused$on." } 'stop' { "Paused$on." } 'play' { "Playing$on." } 'next' { 'Next track.' } 'previous' { 'Previous track.' } })
  }
  'screenshot' {
    if (Test-Locked) { Done "$($env:COMPUTERNAME.ToLower()) is locked, so there's nothing to see."; break }
    # small enough to come back over SSH quickly, big enough to read on the phone
    Done ([JarvisScreen]::Jpeg(3440, 70))
  }
  default { Done "I can't do $Action on the desktop." }
}
