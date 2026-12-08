param(
  [Parameter(Mandatory = $true)][string]$Pptx,
  [Parameter(Mandatory = $true)][string]$Out,
  [int]$DefaultSeconds = 5
)
$ErrorActionPreference = 'Stop'
$pp = New-Object -ComObject PowerPoint.Application
try {
  $pres = $pp.Presentations.Open($Pptx, $true, $false, $false)
  Write-Output "OPENED slides=$($pres.Slides.Count) shapes_slide1=$($pres.Slides.Item(1).Shapes.Count)"
  $animCount = 0
  foreach ($slide in $pres.Slides) { $animCount += $slide.TimeLine.MainSequence.Count }
  Write-Output "EFFECTS=$animCount"
  $pres.CreateVideo($Out, $true, $DefaultSeconds, 1080, 30, 85)
  $deadline = (Get-Date).AddSeconds(150)
  do {
    Start-Sleep -Milliseconds 1500
    $status = $pres.CreateVideoStatus
  } while ($status -eq 1 -and (Get-Date) -lt $deadline)
  Write-Output "STATUS=$status"
  if (Test-Path $Out) { Write-Output "FILE=$((Get-Item $Out).Length)" }
  $pres.Close()
}
finally {
  $pp.Quit()
  [System.Runtime.InteropServices.Marshal]::ReleaseComObject($pp) | Out-Null
}
