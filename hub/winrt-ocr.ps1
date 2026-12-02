param(
  [Parameter(Mandatory=$true)][string]$ImagePath,
  [string]$Query = ""
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

Add-Type -AssemblyName System.Runtime.WindowsRuntime
[Windows.Storage.StorageFile, Windows.Storage, ContentType=WindowsRuntime] | Out-Null
[Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType=WindowsRuntime] | Out-Null
[Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType=WindowsRuntime] | Out-Null

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]

function Await-WinRT($WinRtTask, $ResultType) {
  $netTask = $asTaskGeneric.MakeGenericMethod($ResultType).Invoke($null, @($WinRtTask))
  $netTask.Wait(-1) | Out-Null
  return $netTask.Result
}

$fullPath = [System.IO.Path]::GetFullPath($ImagePath)
$file = Await-WinRT ([Windows.Storage.StorageFile]::GetFileFromPathAsync($fullPath)) ([Windows.Storage.StorageFile])
$stream = Await-WinRT ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
$decoder = Await-WinRT ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
$bitmap = Await-WinRT ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])

$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
if (-not $engine) {
  $lang = [Windows.Globalization.Language]::new("en-US")
  $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($lang)
}
$ocrResult = Await-WinRT ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])

$linesOut = @()
$matchesOut = @()
$terms = @()
if ($Query) {
  $terms = ($Query -split '\|') | ForEach-Object { $_.Trim() } | Where-Object { $_.Length -gt 0 }
}

foreach ($line in $ocrResult.Lines) {
  $minX = [double]::PositiveInfinity
  $minY = [double]::PositiveInfinity
  $maxX = 0.0
  $maxY = 0.0
  foreach ($w in $line.Words) {
    $r = $w.BoundingRect
    if ($r.X -lt $minX) { $minX = $r.X }
    if ($r.Y -lt $minY) { $minY = $r.Y }
    if (($r.X + $r.Width) -gt $maxX) { $maxX = $r.X + $r.Width }
    if (($r.Y + $r.Height) -gt $maxY) { $maxY = $r.Y + $r.Height }
  }
  if ([double]::IsInfinity($minX)) { continue }
  $wVal = [Math]::Round($maxX - $minX)
  $hVal = [Math]::Round($maxY - $minY)
  $xVal = [Math]::Round($minX)
  $yVal = [Math]::Round($minY)
  $cx = [Math]::Round($minX + ($maxX - $minX) / 2.0)
  $cy = [Math]::Round($minY + ($maxY - $minY) / 2.0)
  $compactText = ($line.Text -replace '(?<=[\u4e00-\u9fff])\s+(?=[\u4e00-\u9fff])', '')
  $item = [ordered]@{
    text = $compactText
    x = $xVal
    y = $yVal
    width = $wVal
    height = $hVal
    cx = $cx
    cy = $cy
  }
  $linesOut += $item

  if ($terms.Count -gt 0) {
    $matched = $false
    foreach ($t in $terms) {
      if ($compactText.IndexOf($t, [System.StringComparison]::OrdinalIgnoreCase) -ge 0 -or
          $line.Text.IndexOf($t, [System.StringComparison]::OrdinalIgnoreCase) -ge 0) {
        $matched = $true
        break
      }
    }
    if ($matched) {
      $matchesOut += $item
    }
  }
}

$stream.Dispose()
$bitmap.Dispose()

$payload = [ordered]@{
  width = $decoder.PixelWidth
  height = $decoder.PixelHeight
  lineCount = $linesOut.Count
  query = $Query
  matches = $matchesOut
  lines = if ($terms.Count -gt 0 -and $matchesOut.Count -gt 0) { $linesOut | Select-Object -First 40 } else { $linesOut | Select-Object -First 80 }
}
$payload | ConvertTo-Json -Depth 5 -Compress
