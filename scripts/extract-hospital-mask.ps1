param(
  [string]$MaskPath = "tmp\image-1780145206706.png",
  [string]$OutputJsonPath = "tmp\hospital-mask-extraction.json",
  [string]$PreviewPath = "tmp\hospital-mask-extraction-preview.png",
  [int]$CellSize = 8,
  [int]$MinGreenPercent = 35,
  [int]$MinRedPercent = 18,
  [int]$MinYellowPercent = 18
)

Set-StrictMode -Version Latest
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Runtime

function New-RectPolygon($x, $y, $w, $h, $id) {
  return @{
    id = $id
    points = @(
      @{ x = $x; y = $y },
      @{ x = $x + $w; y = $y },
      @{ x = $x + $w; y = $y + $h },
      @{ x = $x; y = $y + $h }
    )
  }
}

function Merge-CellsToRectangles($cells, $prefix, $cellSize) {
  $byRow = @{}
  foreach ($cell in $cells) {
    $rowKey = [string]$cell.cy
    if (-not $byRow.ContainsKey($rowKey)) { $byRow[$rowKey] = New-Object System.Collections.Generic.List[object] }
    $byRow[$rowKey].Add($cell) | Out-Null
  }

  $rowRuns = New-Object System.Collections.Generic.List[object]
  foreach ($rowKey in ($byRow.Keys | Sort-Object {[int]$_})) {
    $rowCells = $byRow[$rowKey] | Sort-Object cx
    $start = $null
    $prev = $null
    foreach ($cell in $rowCells) {
      if ($null -eq $start) {
        $start = $cell.cx
        $prev = $cell.cx
        continue
      }
      if ($cell.cx -eq $prev + 1) {
        $prev = $cell.cx
        continue
      }
      $rowRuns.Add(@{ y = [int]$rowKey; x1 = $start; x2 = $prev }) | Out-Null
      $start = $cell.cx
      $prev = $cell.cx
    }
    if ($null -ne $start) { $rowRuns.Add(@{ y = [int]$rowKey; x1 = $start; x2 = $prev }) | Out-Null }
  }

  $active = @{}
  $rects = New-Object System.Collections.Generic.List[object]
  foreach ($run in ($rowRuns | Sort-Object y, x1, x2)) {
    $finishedKeys = @()
    foreach ($activeKey in @($active.Keys)) {
      if ($active[$activeKey].y2 -lt $run.y - 1) { $finishedKeys += $activeKey }
    }
    foreach ($finishedKey in $finishedKeys) {
      $rects.Add($active[$finishedKey]) | Out-Null
      $active.Remove($finishedKey)
    }

    $key = "$($run.x1):$($run.x2)"
    if ($active.ContainsKey($key) -and $active[$key].y2 -eq $run.y - 1) {
      $active[$key].y2 = $run.y
    } else {
      $active[$key] = @{ x1 = $run.x1; x2 = $run.x2; y1 = $run.y; y2 = $run.y }
    }
  }
  foreach ($rect in $active.Values) { $rects.Add($rect) | Out-Null }

  $index = 0
  return @($rects | Sort-Object y1, x1 | ForEach-Object {
    $index += 1
    $x = $_.x1 * $cellSize
    $y = $_.y1 * $cellSize
    $w = ($_.x2 - $_.x1 + 1) * $cellSize
    $h = ($_.y2 - $_.y1 + 1) * $cellSize
    New-RectPolygon $x $y $w $h "$prefix-$index"
  })
}

$resolvedMask = Resolve-Path $MaskPath
$bitmap = [System.Drawing.Bitmap]::FromFile($resolvedMask)
try {
  if ($bitmap.Width -ne 3840 -or $bitmap.Height -ne 2160) {
    throw "Mask must be exactly 3840x2160. Actual: $($bitmap.Width)x$($bitmap.Height)"
  }

  $rect = New-Object System.Drawing.Rectangle 0, 0, $bitmap.Width, $bitmap.Height
  $data = $bitmap.LockBits($rect, [System.Drawing.Imaging.ImageLockMode]::ReadOnly, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  try {
    $bytes = New-Object byte[] ($data.Stride * $data.Height)
    [Runtime.InteropServices.Marshal]::Copy($data.Scan0, $bytes, 0, $bytes.Length)
  } finally {
    $bitmap.UnlockBits($data)
  }

  $cols = [Math]::Floor($bitmap.Width / $CellSize)
  $rows = [Math]::Floor($bitmap.Height / $CellSize)
  $greenCells = New-Object System.Collections.Generic.List[object]
  $redCells = New-Object System.Collections.Generic.List[object]
  $yellowCells = New-Object System.Collections.Generic.List[object]
  $rawGreen = 0
  $rawRed = 0
  $rawYellow = 0
  $rawOther = 0

  for ($cy = 0; $cy -lt $rows; $cy += 1) {
    for ($cx = 0; $cx -lt $cols; $cx += 1) {
      $green = 0
      $red = 0
      $yellow = 0
      for ($dy = 0; $dy -lt $CellSize; $dy += 1) {
        $py = $cy * $CellSize + $dy
        for ($dx = 0; $dx -lt $CellSize; $dx += 1) {
          $px = $cx * $CellSize + $dx
          $offset = $py * $data.Stride + $px * 4
          $b = [int]$bytes[$offset]
          $g = [int]$bytes[$offset + 1]
          $r = [int]$bytes[$offset + 2]

          if ($r -ge 170 -and $g -ge 140 -and $b -le 120 -and [Math]::Abs($r - $g) -le 95) {
            $yellow += 1
            $rawYellow += 1
          } elseif ($r -ge 130 -and $r -gt ($g * 1.35) -and $r -gt ($b * 1.35)) {
            $red += 1
            $rawRed += 1
          } elseif ($g -ge 160 -and $g -gt ($r * 1.75) -and $g -gt ($b * 1.6)) {
            $green += 1
            $rawGreen += 1
          } else {
            $rawOther += 1
          }
        }
      }
      $samples = $CellSize * $CellSize
      $greenPercent = [Math]::Round($green * 100 / $samples)
      $redPercent = [Math]::Round($red * 100 / $samples)
      $yellowPercent = [Math]::Round($yellow * 100 / $samples)
      if ($yellowPercent -ge $MinYellowPercent) {
        $yellowCells.Add(@{ cx = $cx; cy = $cy }) | Out-Null
      } elseif ($redPercent -ge $MinRedPercent) {
        $redCells.Add(@{ cx = $cx; cy = $cy }) | Out-Null
      } elseif ($greenPercent -ge $MinGreenPercent) {
        $greenCells.Add(@{ cx = $cx; cy = $cy }) | Out-Null
      }
    }
  }

  $walkable = Merge-CellsToRectangles $greenCells "walkable-mask" $CellSize
  $blocked = Merge-CellsToRectangles $redCells "blocked-mask" $CellSize
  $occluders = @()
  foreach ($polygon in (Merge-CellsToRectangles $yellowCells "occluder-mask" $CellSize)) {
    $minY = ($polygon.points | ForEach-Object { [int]$_['y'] } | Measure-Object -Minimum).Minimum
    $occluders += $polygon + @{ zY = [int]$minY }
  }

  $result = @{
    source = @{
      maskPath = (Resolve-Path $MaskPath).Path
      width = $bitmap.Width
      height = $bitmap.Height
      cellSize = $CellSize
      thresholds = @{
        minGreenPercent = $MinGreenPercent
        minRedPercent = $MinRedPercent
        minYellowPercent = $MinYellowPercent
      }
      rawPixels = @{
        green = $rawGreen
        red = $rawRed
        yellow = $rawYellow
        other = $rawOther
      }
      cells = @{
        green = $greenCells.Count
        red = $redCells.Count
        yellow = $yellowCells.Count
      }
    }
    walkablePolygons = $walkable
    collisionPolygons = $blocked
    occluders = $occluders
  }

  Set-Content -LiteralPath $OutputJsonPath -Encoding UTF8 -Value ($result | ConvertTo-Json -Depth 20)

  $preview = New-Object System.Drawing.Bitmap($bitmap.Width, $bitmap.Height, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $graphics = [System.Drawing.Graphics]::FromImage($preview)
  try {
    $graphics.Clear([System.Drawing.Color]::FromArgb(255, 24, 24, 24))
    $brushGreen = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 0, 255, 0))
    $brushRed = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 255, 0, 0))
    $brushYellow = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 255, 255, 0))
    foreach ($cell in $greenCells) { $graphics.FillRectangle($brushGreen, $cell.cx * $CellSize, $cell.cy * $CellSize, $CellSize, $CellSize) }
    foreach ($cell in $redCells) { $graphics.FillRectangle($brushRed, $cell.cx * $CellSize, $cell.cy * $CellSize, $CellSize, $CellSize) }
    foreach ($cell in $yellowCells) { $graphics.FillRectangle($brushYellow, $cell.cx * $CellSize, $cell.cy * $CellSize, $CellSize, $CellSize) }
    $brushGreen.Dispose()
    $brushRed.Dispose()
    $brushYellow.Dispose()
    $preview.Save($PreviewPath, [System.Drawing.Imaging.ImageFormat]::Png)
  } finally {
    $graphics.Dispose()
    $preview.Dispose()
  }

  "mask=$($resolvedMask.Path)"
  "json=$((Resolve-Path $OutputJsonPath).Path)"
  "preview=$((Resolve-Path $PreviewPath).Path)"
  "cells green=$($greenCells.Count) red=$($redCells.Count) yellow=$($yellowCells.Count)"
  "polygons walkable=$($walkable.Count) blocked=$($blocked.Count) occluders=$($occluders.Count)"
  "raw green=$rawGreen red=$rawRed yellow=$rawYellow other=$rawOther"
} finally {
  $bitmap.Dispose()
}
