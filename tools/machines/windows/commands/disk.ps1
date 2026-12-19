# "How much space is left?": free space on each drive, fullest first.
$parts = foreach ($v in Get-Volume | Where-Object { $_.DriveLetter -and $_.DriveType -eq 'Fixed' -and $_.Size -gt 0 } | Sort-Object { $_.SizeRemaining / $_.Size }) {
  $free = $v.SizeRemaining / 1GB
  $f = if ($free -ge 1000) { '{0:0.0} terabytes' -f ($free / 1024) } elseif ($free -ge 10) { '{0:0} gigabytes' -f $free } else { '{0:0.0} gigabytes' -f $free }
  "drive $($v.DriveLetter) has $f free, $([int](100 * ($v.Size - $v.SizeRemaining) / $v.Size))% full"
}
$parts = @($parts)
if (-not $parts) { "I couldn't read the drives."; exit }
$t = if ($parts.Count -le 1) { $parts[0] } else { ($parts[0..($parts.Count - 2)] -join ', ') + ' and ' + $parts[-1] }
"On $($env:COMPUTERNAME.ToLower()), " + $t + '.'
