# "How hot is the PC?": CPU and GPU temperatures plus CPU load, in degrees Celsius.
# Windows has no reliable CPU temperature of its own. Best: run LibreHardwareMonitor (Options > Run on Windows startup,
# and Options > Remote Web Server is not needed): its sensors appear in WMI and are used here. Without it, this uses
# the ACPI thermal zone (a motherboard reading, often not the CPU itself) and nvidia-smi for NVIDIA cards.
$name = $env:COMPUTERNAME.ToLower()
$parts = [Collections.Generic.List[string]]::new()
$hint = ''
$lhm = $null
foreach ($ns in 'root/LibreHardwareMonitor', 'root/OpenHardwareMonitor') {
  try { $lhm = @(Get-CimInstance -Namespace $ns -ClassName Sensor -Filter "SensorType='Temperature'" -ErrorAction Stop); if ($lhm) { break } } catch { }
}
if ($lhm) {
  $hw = @{}
  try { Get-CimInstance -Namespace $ns -ClassName Hardware -ErrorAction Stop | ForEach-Object { $hw[$_.Identifier] = $_.HardwareType } } catch { }
  $cpu = $lhm | Where-Object { $_.Identifier -match '^/(amdcpu|intelcpu)/' } | Sort-Object { if ($_.Name -match 'Package|Tctl|Tdie') { 0 } else { 1 } }, { - $_.Value } | Select-Object -First 1
  $gpu = $lhm | Where-Object { $_.Identifier -match '^/gpu' } | Sort-Object { if ($_.Name -match 'Core|Edge') { 0 } else { 1 } } | Select-Object -First 1
  $hot = $lhm | Where-Object { $_.Identifier -match '^/gpu' -and $_.Name -match 'Hot ?Spot|Junction' } | Select-Object -First 1
  if ($cpu) { $parts.Add("the CPU is at $([int]$cpu.Value) degrees") }
  if ($gpu) { $parts.Add("the graphics card at $([int]$gpu.Value)" + $(if ($hot) { ", hotspot $([int]$hot.Value)" } else { '' })) }
} else {
  try {
    $z = Get-CimInstance Win32_PerfFormattedData_Counters_ThermalZoneInformation -ErrorAction Stop |
      ForEach-Object { if ($_.HighPrecisionTemperature) { $_.HighPrecisionTemperature / 10 - 273.15 } else { $_.Temperature - 273.15 } } |
      Where-Object { $_ -gt 0 -and $_ -lt 120 } | Measure-Object -Maximum
    if ($z.Count) { $parts.Add("the motherboard sensor says $([int]$z.Maximum) degrees") }
  } catch { }
  $smi = Get-Command nvidia-smi -ErrorAction SilentlyContinue
  if ($smi) {
    $t = (& $smi.Source --query-gpu=temperature.gpu --format=csv,noheader,nounits 2>$null | Select-Object -First 1)
    if ("$t".Trim() -match '^\d+$') { $parts.Add("the graphics card is at $($t.Trim()) degrees") }
  }
  $hint = ' For the real CPU and graphics card temperatures, run LibreHardwareMonitor on this PC.'
}
try {
  $load = (Get-CimInstance Win32_Processor -ErrorAction Stop | Measure-Object LoadPercentage -Average).Average
  if ($null -ne $load) { $parts.Add("CPU load is $([int]$load)%") }
} catch { }
if (-not $parts.Count) { "I can't read any temperatures on $name.$hint"; exit }
$a = @($parts)
$t = if ($a.Count -le 1) { $a[0] } else { ($a[0..($a.Count - 2)] -join ', ') + ' and ' + $a[-1] }
"On $name, $t." + $(if ($a -match 'degrees') { ' All in Celsius.' } else { '' }) + $hint
