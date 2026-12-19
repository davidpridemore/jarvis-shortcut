# "Is my download / game update done?": browser downloads still in Downloads, and Steam downloads and updates.
$name = $env:COMPUTERNAME.ToLower()
function Join-Spoken($items) { $a = @($items); if ($a.Count -le 1) { return ($a -join '') }; ($a[0..($a.Count - 2)] -join ', ') + ' and ' + $a[-1] }
$busy = [Collections.Generic.List[string]]::new()
$waiting = [Collections.Generic.List[string]]::new()
$queued = [Collections.Generic.List[string]]::new()

# browsers: Chrome and Edge write .crdownload, Firefox .part, until the download is done
$dl = try { (New-Object -ComObject Shell.Application).NameSpace('shell:Downloads').Self.Path } catch { $null }
if (-not $dl) { $dl = Join-Path $env:USERPROFILE 'Downloads' }
$partial = @(Get-ChildItem $dl -File -Force -ErrorAction SilentlyContinue | Where-Object { $_.Extension -in '.crdownload', '.part', '.partial', '.download' })
$active = @($partial | Where-Object { $_.LastWriteTime -gt (Get-Date).AddMinutes(-2) })
if ($active.Count -eq 1) { $busy.Add('a browser download is still running') } elseif ($active.Count) { $busy.Add("$($active.Count) browser downloads are still running") }
$stalled = $partial.Count - $active.Count
if ($stalled -eq 1) { $waiting.Add('one browser download stopped before it finished') } elseif ($stalled -gt 1) { $waiting.Add("$stalled browser downloads stopped before they finished") }
$recent = @(Get-ChildItem $dl -File -ErrorAction SilentlyContinue | Where-Object { $_.Extension -notin '.crdownload', '.part', '.partial', '.download', '.tmp' -and $_.LastWriteTime -gt (Get-Date).AddHours(-3) } | Sort-Object LastWriteTime -Descending)

# Steam: each game's appmanifest says whether it's installed, updating or waiting for an update
$steam = try { (Get-ItemProperty 'HKCU:\Software\Valve\Steam' -ErrorAction Stop).SteamPath -replace '/', '\' } catch { $null }
$steamUp = [bool](Get-Process steam -ErrorAction SilentlyContinue)
if ($steam -and (Test-Path $steam)) {
  $libs = @(Join-Path $steam 'steamapps')
  $vdf = Join-Path $steam 'steamapps\libraryfolders.vdf'
  if (Test-Path $vdf) { $libs += [regex]::Matches((Get-Content $vdf -Raw), '"path"\s+"([^"]+)"') | ForEach-Object { Join-Path ($_.Groups[1].Value -replace '\\\\', '\') 'steamapps' } }
  foreach ($m in Get-ChildItem ($libs | Sort-Object -Unique) -Filter 'appmanifest_*.acf' -ErrorAction SilentlyContinue) {
    $acf = Get-Content $m.FullName -Raw
    $get = { param($k) $x = [regex]::Match($acf, '"' + $k + '"\s+"([^"]*)"'); if ($x.Success) { $x.Groups[1].Value } else { '' } }
    $flags = [long](& $get 'StateFlags'); $game = & $get 'name'
    if (-not $game -or $flags -eq 4) { continue }
    $total = [double]("0" + (& $get 'BytesToDownload')); $done = [double]("0" + (& $get 'BytesDownloaded'))
    $pct = if ($total -gt 0 -and $done -gt 0) { " ($([int](100 * $done / $total))% downloaded)" } else { '' }
    # 256 update running, 1024 started, 1048576 downloading, 2097152 staging, 4194304 committing, 524288 preallocating
    if ($flags -band (256 + 1024 + 524288 + 1048576 + 2097152 + 4194304)) { $busy.Add("Steam is updating $game$pct") }
    elseif ($flags -band (2 + 512)) { $queued.Add("$game$pct") }
  }
}
# a long list of games is too much to listen to
if ($queued.Count -eq 1) { $waiting.Add("$($queued[0]) has an update waiting") }
elseif ($queued.Count -le 3 -and $queued.Count) { $waiting.Add("$(Join-Spoken $queued) have updates waiting") }
elseif ($queued.Count) { $waiting.Add("$($queued.Count) Steam games have updates waiting") }

if ($busy.Count) {
  $t = "Not yet. On $name, $(Join-Spoken $busy)."
} else {
  $t = "Yes, nothing is downloading on $name."
  if ($recent) { $t += " The newest file in Downloads is $($recent[0].Name)." }
}
if ($waiting.Count) { $w = Join-Spoken $waiting; $t += ' ' + $w.Substring(0, 1).ToUpper() + $w.Substring(1) + '.' }
if ($steam -and -not $steamUp -and $waiting.Count) { $t += " Steam isn't running." }
$t
