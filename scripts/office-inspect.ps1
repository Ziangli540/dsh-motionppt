param([Parameter(Mandatory = $true)][string]$Pptx)
$ErrorActionPreference = 'Stop'
$pp = New-Object -ComObject PowerPoint.Application
try {
  $pres = $pp.Presentations.Open($Pptx, $true, $false, $false)
  Write-Output "SLIDES=$($pres.Slides.Count)"
  for ($i = 1; $i -le $pres.Slides.Count; $i++) {
    $slide = $pres.Slides.Item($i)
    $seq = $slide.TimeLine.MainSequence
    Write-Output ("SLIDE=$i SHAPES=" + $slide.Shapes.Count + " EFFECTS=" + $seq.Count)
    for ($j = 1; $j -le $seq.Count; $j++) {
      $effect = $seq.Item($j)
      $shapeName = ''
      try { $shapeName = $effect.Shape.Name } catch { $shapeName = '(n/a)' }
      $dur = 0
      try { $dur = $effect.Timing.Duration } catch { $dur = -1 }
      $trigger = ''
      try { $trigger = $effect.Timing.TriggerType } catch { $trigger = '-1' }
      Write-Output ("  E{0} name={1} shape={2} type={3} dur={4} trigger={5}" -f $j, $effect.EffectType, $shapeName, $effect.EffectInformation.EffectType, $dur, $trigger)
    }
  }
  $pres.Close()
}
finally {
  $pp.Quit()
  [System.Runtime.InteropServices.Marshal]::ReleaseComObject($pp) | Out-Null
}
