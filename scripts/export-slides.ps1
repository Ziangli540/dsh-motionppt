param(
  [Parameter(Mandatory = $true)][string]$Pptx,
  [Parameter(Mandatory = $true)][string]$OutDir,
  [int]$Width = 1920,
  [int]$Height = 1080
)
# 逐页导出 PNG。需要桌面版 PowerPoint；无 PowerPoint 时本脚本报错退出，不生成占位图。
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$pp = New-Object -ComObject PowerPoint.Application
try {
  $pres = $pp.Presentations.Open($Pptx, $true, $false, $false)
  $count = $pres.Slides.Count
  Write-Output "OPENED slides=$count"
  for ($i = 1; $i -le $count; $i++) {
    $target = Join-Path $OutDir ("slide-{0:d2}.png" -f $i)
    $pres.Slides.Item($i).Export($target, 'PNG', $Width, $Height)
    $size = (Get-Item $target).Length
    Write-Output ("SLIDE {0} -> {1} ({2} bytes)" -f $i, $target, $size)
  }
  $pres.Close()
}
finally {
  $pp.Quit()
  [System.Runtime.InteropServices.Marshal]::ReleaseComObject($pp) | Out-Null
}
