# "Is everything OK?": a short spoken report on this PC.
# Checks disks (90% full is a problem, 85% is mentioned), memory, Ollama (if installed) and a restart waiting after updates.
param([string]$Arg = '')
$problems = [Collections.Generic.List[string]]::new()
$notes = [Collections.Generic.List[string]]::new()
$up = [Collections.Generic.List[string]]::new()
function Join-Spoken($items) {
  $a = @($items)
  if ($a.Count -le 1) { return ($a -join '') }
  ($a[0..($a.Count - 2)] -join ', ') + ' and ' + $a[-1]
}

# disks
$top = $null
try {
  foreach ($v in Get-Volume -ErrorAction Stop | Where-Object { $_.DriveLetter -and $_.DriveType -eq 'Fixed' -and $_.Size -gt 0 }) {
    $pct = [int][math]::Round(100 * ($v.Size - $v.SizeRemaining) / $v.Size)
    if ($null -eq $top -or $pct -gt $top) { $top = $pct }
    if ($pct -ge 90) { $problems.Add("drive $($v.DriveLetter) is $pct% full") }
    elseif ($pct -ge 85) { $notes.Add("drive $($v.DriveLetter) is getting full, $pct%") }
  }
} catch { }

# memory
try {
  $os = Get-CimInstance Win32_OperatingSystem -ErrorAction Stop
  if ($os.FreePhysicalMemory * 10 -lt $os.TotalVisibleMemorySize) { $problems.Add('memory is almost full') }
} catch { }

# Ollama, only where it is installed
$hasOllama = (Get-Command ollama -ErrorAction SilentlyContinue) -or (Test-Path "$env:LOCALAPPDATA\Programs\Ollama\ollama.exe")
if ($hasOllama) {
  try {
    Invoke-RestMethod 'http://localhost:11434/api/version' -TimeoutSec 5 -ErrorAction Stop | Out-Null
    $up.Add('Ollama')
    try {
      $loaded = @((Invoke-RestMethod 'http://localhost:11434/api/ps' -TimeoutSec 5 -ErrorAction Stop).models)
      if ($loaded.Count -gt 0) { $notes.Add("$($loaded[0].name) is loaded") }
    } catch { }
  } catch { $problems.Add("Ollama isn't answering") }
}

# a restart waiting after updates
if ((Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\WindowsUpdate\Auto Update\RebootRequired') -or
    (Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Component Based Servicing\RebootPending')) {
  $notes.Add('it needs a restart for updates')
}

$name = $env:COMPUTERNAME.ToLower()
if ($problems.Count -gt 0) {
  $count = if ($problems.Count -eq 1) { 'One problem' } else { "$($problems.Count) problems" }
  $text = "$count on ${name}: $(Join-Spoken $problems). Everything else is fine."
} else {
  $good = @()
  if ($up.Count -gt 0) { $good += (Join-Spoken $up) + ' is up' }
  if ($null -ne $top) { $good += "the fullest drive is at $top%" }
  $text = "Everything's fine on $name" + $(if ($good) { ': ' + (Join-Spoken $good) } else { '' }) + '.'
}
if ($notes.Count -gt 0) {
  $n = Join-Spoken $notes
  $text += ' ' + $n.Substring(0, 1).ToUpper() + $n.Substring(1) + '.'
}
$text
