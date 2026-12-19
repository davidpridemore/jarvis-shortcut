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

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class JarvisWin {
  [DllImport("user32.dll")] public static extern bool LockWorkStation();
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("powrprof.dll")] public static extern bool SetSuspendState(bool hibernate, bool force, bool noWakeEvents);
  public static void Key(byte vk) { keybd_event(vk, 0, 0, UIntPtr.Zero); keybd_event(vk, 0, 2, UIntPtr.Zero); }
  [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
  [DllImport("advapi32.dll")] static extern bool OpenProcessToken(IntPtr p, uint access, out IntPtr tok);
  [DllImport("advapi32.dll")] static extern bool LookupPrivilegeValue(string sys, string name, out long luid);
  [DllImport("advapi32.dll")] static extern bool AdjustTokenPrivileges(IntPtr tok, bool none, ref Priv p, int len, IntPtr prev, IntPtr rlen);
  [StructLayout(LayoutKind.Sequential, Pack = 1)] struct Priv { public int Count; public long Luid; public int Attr; }
  // sleep needs the shutdown right switched on (every user has it, but it starts switched off)
  public static bool Suspend() {
    IntPtr tok; var p = new Priv { Count = 1, Attr = 2 };
    if (OpenProcessToken(GetCurrentProcess(), 0x28, out tok) && LookupPrivilegeValue(null, "SeShutdownPrivilege", out p.Luid))
      AdjustTokenPrivileges(tok, false, ref p, 0, IntPtr.Zero, IntPtr.Zero);
    return SetSuspendState(false, false, false);
  }
}
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
  int RegisterControlChangeNotify(IntPtr p); int UnregisterControlChangeNotify(IntPtr p);
  int GetChannelCount(out uint n);
  int SetMasterVolumeLevel(float db, ref Guid ctx); int SetMasterVolumeLevelScalar(float level, ref Guid ctx);
  int GetMasterVolumeLevel(out float db); int GetMasterVolumeLevelScalar(out float level);
  int SetChannelVolumeLevel(uint ch, float db, ref Guid ctx); int SetChannelVolumeLevelScalar(uint ch, float level, ref Guid ctx);
  int GetChannelVolumeLevel(uint ch, out float db); int GetChannelVolumeLevelScalar(uint ch, out float level);
  int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid ctx); int GetMute(out bool mute);
}
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice { int Activate(ref Guid iid, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator { int NotImpl1(); int GetDefaultAudioEndpoint(int flow, int role, out IMMDevice dev); }
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumerator { }
public static class JarvisAudio {
  static IAudioEndpointVolume Vol() {
    var e = (IMMDeviceEnumerator)new MMDeviceEnumerator(); IMMDevice d;
    Marshal.ThrowExceptionForHR(e.GetDefaultAudioEndpoint(0, 1, out d));
    var iid = typeof(IAudioEndpointVolume).GUID; object o;
    Marshal.ThrowExceptionForHR(d.Activate(ref iid, 23, IntPtr.Zero, out o));
    return (IAudioEndpointVolume)o;
  }
  public static int Get() { float v; Vol().GetMasterVolumeLevelScalar(out v); return (int)Math.Round(v * 100); }
  public static void Set(int pct) { var g = Guid.Empty; Vol().SetMasterVolumeLevelScalar(Math.Max(0, Math.Min(100, pct)) / 100f, ref g); }
  public static bool Muted() { bool m; Vol().GetMute(out m); return m; }
  public static void Mute(bool m) { var g = Guid.Empty; Vol().SetMute(m, ref g); }
}
'@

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
    Add-Type -AssemblyName System.Windows.Forms, System.Drawing
    [void][JarvisWin]::SetProcessDPIAware()
    $b = [System.Windows.Forms.SystemInformation]::VirtualScreen
    $bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.CopyFromScreen($b.Left, $b.Top, 0, 0, $bmp.Size); $g.Dispose()
    # small enough to come back over SSH quickly, big enough to read on the phone
    $scale = [math]::Min(1, 1920 / $b.Width)
    $w = [int]($b.Width * $scale); $h = [int]($b.Height * $scale)
    $small = New-Object System.Drawing.Bitmap $w, $h
    $g = [System.Drawing.Graphics]::FromImage($small)
    $g.InterpolationMode = 'HighQualityBicubic'; $g.DrawImage($bmp, 0, 0, $w, $h); $g.Dispose(); $bmp.Dispose()
    $enc = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object MimeType -eq 'image/jpeg'
    $p = New-Object System.Drawing.Imaging.EncoderParameters 1
    $p.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), ([long]75)
    $ms = New-Object IO.MemoryStream
    $small.Save($ms, $enc, $p); $small.Dispose()
    Done ([Convert]::ToBase64String($ms.ToArray()))
  }
  default { Done "I can't do $Action on the desktop." }
}
