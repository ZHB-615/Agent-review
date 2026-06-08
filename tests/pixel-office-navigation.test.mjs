import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const root = process.cwd()
const navigationFile = path.join(root, 'lib/pixel-office/navigation/officeNavigation.ts')
const mapRuntimeFile = path.join(root, 'lib/pixel-office/map/officeMapRuntime.ts')
const hospitalMapFile = path.join(root, 'lib/pixel-office/map/hospitalOfficeV2Map.ts')
const hospitalMaskFile = path.join(root, 'lib/pixel-office/map/hospitalOfficeV2Mask.json')
const themeFile = path.join(root, 'lib/pixel-office/themes/officeThemes.ts')
const stateFile = path.join(root, 'lib/pixel-office/engine/officeState.ts')
const charactersFile = path.join(root, 'lib/pixel-office/engine/characters.ts')
const pageFile = path.join(root, 'app/pixel-office/page.tsx')
const rendererFile = path.join(root, 'lib/pixel-office/engine/renderer.ts')
const agentSpriteResolverFile = path.join(root, 'lib/pixel-office/engine/agentSpriteResolver.ts')
const referenceViewportFile = path.join(root, 'lib/pixel-office/referenceViewport.ts')
const financeImageFile = path.join(root, 'public/assets/pixel-office/generated/image-1779431102591.png')
const financeAgentViewsDir = path.join(root, 'public/assets/pixel-office/generated/finance-agents/views')
const hospitalImageFile = path.join(root, 'public/assets/pixel-office/generated/hospital-office-v3-4k.png')
const hospitalAgentViewsDir = path.join(root, 'public/assets/pixel-office/generated/hospital-agents/views')
const hospitalIconsDir = path.join(root, 'public/assets/pixel-office/generated/hospital-icons')

assert.ok(fs.existsSync(navigationFile), 'office navigation config should exist')

const navigationSource = fs.readFileSync(navigationFile, 'utf8')
assert.match(navigationSource, /const mainLoop:\s*NavigationNode\[\]\s*=\s*\[/, 'navigation graph should define a mainLoop layer')
assert.match(navigationSource, /const roomBranches\s*=\s*{[\s\S]*satisfies Partial<Record<NavigationRoomId,\s*RoomEntranceRoute>>/, 'navigation graph should define a roomBranches layer')
assert.match(navigationSource, /mainLoop,\s*\n\s*roomBranches:\s*roomBranches as Record<NavigationRoomId,\s*RoomEntranceRoute>/, 'finance graph should expose mainLoop and roomBranches')
assert.doesNotMatch(navigationSource, /edges:\s*Array<\[/, 'navigation graph should not expose free-form edges')
assert.doesNotMatch(navigationSource, /edges:\s*\[/, 'finance graph should not define arbitrary room-to-room edges')
assert.match(navigationSource, /\[mainNode,\s*route\.doorOutside\][\s\S]*\[route\.doorOutside,\s*route\.doorInside\][\s\S]*\[route\.doorInside,\s*route\.standPoint\]/, 'room branches should render only mainLoopNode -> doorOutside -> doorInside -> standPoint')
assert.match(navigationSource, /const entryPath[\s\S]*targetRoute\.doorOutside[\s\S]*targetRoute\.doorInside[\s\S]*target,/, 'computed navigation paths should append only the target room branch and selected safe dock')
assert.match(navigationSource, /sourceRoute[\s\S]*sourceRoute\.doorInside[\s\S]*sourceRoute\.doorOutside[\s\S]*sourceLoopNode/, 'paths starting inside a room should exit through doorInside -> doorOutside -> source main loop')
assert.doesNotMatch(navigationSource, /startLoopNode = graph\.mainLoop\.some[\s\S]*:\s*graph\.mainLoop\[0\]/, 'paths starting outside the main loop should not jump to graph.mainLoop[0]')
assert.match(navigationSource, /dedupeNavigationPath/, 'computed navigation paths should remove duplicate adjacent nodes')
for (const room of ['risk-testing', 'report-writing', 'knowledge-library']) {
  assert.match(navigationSource, new RegExp(`${room}[\\s\\S]*mainLoopNodeId[\\s\\S]*doorOutside[\\s\\S]*doorInside[\\s\\S]*standPoint`), `${room} should attach to main loop through doorOutside -> doorInside -> standPoint`)
}
assert.match(navigationSource, /findNavigationPath/, 'navigation module should expose graph pathfinding')
assert.match(navigationSource, /nearestNavigationNode/, 'navigation module should expose nearest node lookup')
assert.match(navigationSource, /roleRoomTargets/, 'navigation module should map agent roles to finance rooms')
assert.match(navigationSource, /roleDockTargets/, 'navigation module should allow different roles to use different docks in the same room')
assert.match(navigationSource, /customDockTargets:[\s\S]*custom-research-stand[\s\S]*custom-library-stand/, 'finance navigation graph should distribute custom unknown agents across multiple safe docks')
assert.match(navigationSource, /main-command-stand[\s\S]*coordinator-command-stand/, 'main and coordinator should have separate finance command stands')
assert.match(navigationSource, /const financeBackgroundSize\s*=\s*{\s*width:\s*1633,\s*height:\s*963\s*}\s*as const/, 'navigation graph should pin the current finance image size')
assert.match(navigationSource, /originalSize:\s*financeBackgroundSize/, 'navigation graph should use the pinned finance image size')
assert.match(navigationSource, /agentSafeRadiusPx:\s*2[0-4]/, 'navigation graph should configure an agent safety radius')

if (process.platform === 'win32') {
  const imageSize = execFileSync('powershell', [
    '-NoProfile',
    '-Command',
    `Add-Type -AssemblyName System.Drawing; $img=[System.Drawing.Image]::FromFile('${financeImageFile.replaceAll("'", "''")}'); "$($img.Width)x$($img.Height)"; $img.Dispose()`,
  ], { encoding: 'utf8' }).trim()
  assert.equal(imageSize, '1633x963', 'finance graph coordinates should match the actual rendered background asset')
  for (const view of ['walk-side', 'walk-front', 'walk-back']) {
    assert.ok(fs.existsSync(path.join(financeAgentViewsDir, `finance-main-${view}.png`)), `finance-main-${view}.png should exist as a formal generated asset`)
  }

  const spriteOpaqueBounds = execFileSync('powershell', [
    '-NoProfile',
    '-Command',
    `$dir='${financeAgentViewsDir.replaceAll("'", "''")}'; Add-Type -AssemblyName System.Drawing; foreach($file in Get-ChildItem $dir -Filter 'finance-*.png') { $img=[System.Drawing.Bitmap]::FromFile($file.FullName); $minX=$img.Width; $maxX=-1; for($y=0;$y -lt $img.Height;$y++){ for($x=0;$x -lt $img.Width;$x++){ if($img.GetPixel($x,$y).A -gt 0){ if($x -lt $minX){$minX=$x}; if($x -gt $maxX){$maxX=$x} } } }; $opaqueW=if($maxX -ge $minX){$maxX-$minX+1}else{0}; "$($file.Name):$opaqueW"; $img.Dispose() }`,
  ], { encoding: 'utf8' }).trim().split(/\r?\n/).filter(Boolean)
  for (const line of spriteOpaqueBounds) {
    const [file, width] = line.split(':')
    assert.ok(Number(width) >= 50, `${file} should keep the full role body instead of a narrow slice`)
  }
  const spriteBottomPads = execFileSync('powershell', [
    '-NoProfile',
    '-Command',
    `$dir='${financeAgentViewsDir.replaceAll("'", "''")}'; Add-Type -AssemblyName System.Drawing; foreach($file in Get-ChildItem $dir -Filter 'finance-*.png') { $img=[System.Drawing.Bitmap]::FromFile($file.FullName); $maxY=-1; for($y=0;$y -lt $img.Height;$y++){ for($x=0;$x -lt $img.Width;$x++){ if($img.GetPixel($x,$y).A -gt 0){ if($y -gt $maxY){$maxY=$y} } } }; $bottomPad=if($maxY -ge 0){($img.Height-1)-$maxY}else{$img.Height}; "$($file.Name):$bottomPad"; $img.Dispose() }`,
  ], { encoding: 'utf8' }).trim().split(/\r?\n/).filter(Boolean)
  for (const line of spriteBottomPads) {
    const [file, bottomPad] = line.split(':')
    const maxPad = /side/.test(file) ? 16 : 8
    assert.ok(Number(bottomPad) <= maxPad, `${file} should keep feet near the image bottom so foot anchors do not float`)
  }
  const sideFrameBottomLightPixels = execFileSync('powershell', [
    '-NoProfile',
    '-Command',
    `$dir='${financeAgentViewsDir.replaceAll("'", "''")}'; Add-Type -AssemblyName System.Drawing; foreach($file in Get-ChildItem $dir -Filter 'finance-*-walk-side-*.png') { $img=[System.Drawing.Bitmap]::FromFile($file.FullName); $light=0; $bottom=$img.Height-1; for($x=0;$x -lt $img.Width;$x++){ $c=$img.GetPixel($x,$bottom); if($c.A -gt 0 -and $c.R -gt 150 -and $c.G -gt 150 -and $c.B -gt 150){$light++} }; "$($file.Name):$light"; $img.Dispose() }`,
  ], { encoding: 'utf8' }).trim().split(/\r?\n/).filter(Boolean)
  for (const line of sideFrameBottomLightPixels) {
    const [file, lightPixels] = line.split(':')
    assert.ok(Number(lightPixels) <= 3, `${file} should not keep the source ground guide line under the feet`)
  }
  const sideFrameInteriorLightComponents = execFileSync('powershell', [
    '-NoProfile',
    '-Command',
    `$dir='${financeAgentViewsDir.replaceAll("'", "''")}'; Add-Type -AssemblyName System.Drawing; foreach($file in Get-ChildItem $dir -Filter 'finance-*-walk-side-*.png') { $img=[System.Drawing.Bitmap]::FromFile($file.FullName); $w=$img.Width; $h=$img.Height; $seen=New-Object 'bool[,]' $w,$h; $bad=0; for($sy=0;$sy -lt $h;$sy++){ for($sx=0;$sx -lt $w;$sx++){ if($seen[$sx,$sy]){continue}; $seen[$sx,$sy]=$true; $c=$img.GetPixel($sx,$sy); $spread=([Math]::Max($c.R,[Math]::Max($c.G,$c.B))-[Math]::Min($c.R,[Math]::Min($c.G,$c.B))); if(!($c.A -gt 0 -and $c.R -gt 228 -and $c.G -gt 228 -and $c.B -gt 228 -and $spread -lt 20)){continue}; $q=New-Object System.Collections.Queue; $q.Enqueue(@($sx,$sy)); $count=0; while($q.Count -gt 0){ $p=$q.Dequeue(); $x=[int]$p[0]; $y=[int]$p[1]; $count++; foreach($dx in -1..1){ foreach($dy in -1..1){ $nx=$x+$dx; $ny=$y+$dy; if($nx -lt 0 -or $ny -lt 0 -or $nx -ge $w -or $ny -ge $h -or $seen[$nx,$ny]){continue}; $seen[$nx,$ny]=$true; $nc=$img.GetPixel($nx,$ny); $nspread=([Math]::Max($nc.R,[Math]::Max($nc.G,$nc.B))-[Math]::Min($nc.R,[Math]::Min($nc.G,$nc.B))); if($nc.A -gt 0 -and $nc.R -gt 228 -and $nc.G -gt 228 -and $nc.B -gt 228 -and $nspread -lt 20){$q.Enqueue(@($nx,$ny))} } } }; if($count -gt $bad){$bad=$count} } }; "$($file.Name):$bad"; $img.Dispose() }`,
  ], { encoding: 'utf8' }).trim().split(/\r?\n/).filter(Boolean)
  for (const line of sideFrameInteriorLightComponents) {
    const [file, lightComponentSize] = line.split(':')
    assert.ok(Number(lightComponentSize) <= 24, `${file} should clear enclosed white source-background gaps between legs`)
  }
  const mainBackOpaqueWidth = spriteOpaqueBounds
    .map(line => line.split(':'))
    .find(([file]) => file === 'finance-main-back.png')?.[1]
  assert.ok(Number(mainBackOpaqueWidth) >= 90, 'finance-main-back.png should include the full back silhouette')
  const walkFrameCenterSpread = execFileSync('powershell', [
    '-NoProfile',
    '-Command',
    `$dir='${financeAgentViewsDir.replaceAll("'", "''")}'; Add-Type -AssemblyName System.Drawing; foreach($role in 'finance-main','finance-sre','finance-builder','finance-frontdesk'){ $centers=@(); for($i=0;$i -lt 3;$i++){ $file=Join-Path $dir "$role-walk-side-$i.png"; $img=[System.Drawing.Bitmap]::FromFile($file); $minX=$img.Width; $maxX=-1; for($y=0;$y -lt $img.Height;$y++){ for($x=0;$x -lt $img.Width;$x++){ if($img.GetPixel($x,$y).A -gt 0){ if($x -lt $minX){$minX=$x}; if($x -gt $maxX){$maxX=$x} } } }; $centers += (($minX+$maxX)/2); $img.Dispose() }; "$($role):$([math]::Round((($centers | Measure-Object -Maximum).Maximum - ($centers | Measure-Object -Minimum).Minimum),2))" }`,
  ], { encoding: 'utf8' }).trim().split(/\r?\n/).filter(Boolean)
  for (const line of walkFrameCenterSpread) {
    const [role, spread] = line.split(':')
    assert.ok(Number(spread) <= 2, `${role} walk frames should keep body center stable to prevent flicker`)
  }
  const repairedSideFrameIntegrity = execFileSync('powershell', [
    '-NoProfile',
    '-Command',
    `$dir='${financeAgentViewsDir.replaceAll("'", "''")}'; Add-Type -AssemblyName System.Drawing; foreach($role in 'finance-main','finance-coordinator','finance-builder','finance-writer','finance-tester'){ $base=Join-Path $dir "$role-side.png"; $baseImg=[System.Drawing.Bitmap]::FromFile($base); $baseTop=0; $baseBottom=0; for($y=0;$y -lt $baseImg.Height;$y++){ for($x=0;$x -lt $baseImg.Width;$x++){ if($baseImg.GetPixel($x,$y).A -gt 0){ if($y -lt [int]($baseImg.Height*0.22)){$baseTop++}; if($y -gt [int]($baseImg.Height*0.72)){$baseBottom++} } } }; for($i=0;$i -lt 3;$i++){ $file=Join-Path $dir "$role-walk-side-$i.png"; $img=[System.Drawing.Bitmap]::FromFile($file); $top=0; $bottom=0; $edge=0; for($y=0;$y -lt $img.Height;$y++){ for($x=0;$x -lt $img.Width;$x++){ if($img.GetPixel($x,$y).A -gt 0){ if($y -lt [int]($img.Height*0.22)){$top++}; if($y -gt [int]($img.Height*0.72)){$bottom++}; if($x -eq 0 -or $y -eq 0 -or $x -eq ($img.Width-1) -or $y -eq ($img.Height-1)){$edge++} } } }; "$($role)-$($i):$($top):$($baseTop):$($bottom):$($baseBottom):$($edge)"; $img.Dispose() }; $baseImg.Dispose() }`,
  ], { encoding: 'utf8' }).trim().split(/\r?\n/).filter(Boolean)
  for (const line of repairedSideFrameIntegrity) {
    const [frame, top, baseTop, bottom, baseBottom, edge] = line.split(':')
    assert.ok(Number(top) >= Number(baseTop) * 0.7, `${frame} should keep the head/upper-body pixels from the complete side source`)
    assert.ok(Number(bottom) >= Number(baseBottom) * 0.7, `${frame} should keep the leg/foot pixels from the complete side source`)
    assert.equal(Number(edge), 0, `${frame} should not touch the transparent canvas edge`)
  }
}

if (fs.existsSync(hospitalAgentViewsDir)) {
  const hospitalGuidePixels = execFileSync('powershell', [
    '-NoProfile',
    '-Command',
    `$dir='${hospitalAgentViewsDir.replaceAll("'", "''")}'; Add-Type -AssemblyName System.Drawing; foreach($file in Get-ChildItem $dir -Filter 'hospital-*.png') { $img=[System.Drawing.Bitmap]::FromFile($file.FullName); $guide=0; for($y=0;$y -lt $img.Height;$y++){ for($x=0;$x -lt $img.Width;$x++){ $c=$img.GetPixel($x,$y); if($c.A -gt 0 -and $c.G -gt 95 -and $c.G -gt ($c.R*1.8) -and $c.G -gt ($c.B*1.6)){$guide++} } }; "$($file.Name):$guide"; $img.Dispose() }`,
  ], { encoding: 'utf8' }).trim().split(/\r?\n/).filter(Boolean)
  for (const line of hospitalGuidePixels) {
    const [file, guidePixels] = line.split(':')
    assert.equal(Number(guidePixels), 0, `${file} should not contain green guide/mask pixels under the feet`)
  }
}

const themeSource = fs.readFileSync(themeFile, 'utf8')
assert.match(themeSource, /id:\s*'finance-office'/, 'finance office theme should be registered')
assert.match(themeSource, /image-1779431102591\.png/, 'finance theme should reference the finance background asset')
assert.match(themeSource, /navigationGraph:/, 'finance theme should attach a navigation graph')
assert.match(themeSource, /enableNavigationMovement:\s*true/, 'finance theme should enable graph-based agent movement')
assert.match(themeSource, /renderReferenceSignage:\s*false/, 'finance theme should disable generated signage overlays')
assert.match(themeSource, /referenceAgentSpriteBasePath:\s*'\/assets\/pixel-office\/generated\/finance-agents\/views'/, 'finance theme should use the finance-specific agent sprite directory')
assert.match(themeSource, /agentSpriteProfiles:[\s\S]*main:[\s\S]*finance-main[\s\S]*coordinator:[\s\S]*finance-coordinator[\s\S]*gateway_sre:[\s\S]*finance-sre[\s\S]*frontdesk:[\s\S]*finance-frontdesk/, 'finance theme should map roles to finance-specific sprites')
assert.match(navigationSource, /export const hospitalOfficeNavigationGraph/, 'navigation module should export a hospital navigation graph')
assert.match(navigationSource, /id:\s*'hospital-office-main-loop'/, 'hospital graph should have a stable id')
assert.match(navigationSource, /const hospitalBackgroundSize\s*=\s*{\s*width:\s*1672,\s*height:\s*941\s*}\s*as const/, 'hospital graph should pin the final background size')
assert.match(navigationSource, /originalSize:\s*hospitalBackgroundSize/, 'hospital graph should use the pinned hospital background size')
assert.match(navigationSource, /roleRoomTargets:[\s\S]*main:[\s\S]*main-diagnosis[\s\S]*coordinator:[\s\S]*consultation-room[\s\S]*researcher:[\s\S]*lab-imaging[\s\S]*builder:[\s\S]*treatment-room[\s\S]*writer:[\s\S]*records-archive[\s\S]*tester:[\s\S]*quality-review[\s\S]*gateway_sre:[\s\S]*equipment-ops[\s\S]*frontdesk:[\s\S]*triage-desk[\s\S]*fallback:[\s\S]*assistant-desk/, 'hospital graph should map dynamic OpenClaw role categories and unknown agents to hospital departments')
assert.match(navigationSource, /customDockTargets:[\s\S]*hospital-custom-triage-stand[\s\S]*hospital-custom-quality-stand/, 'hospital navigation graph should distribute custom unknown agents across multiple safe docks')
assert.match(themeSource, /navigationGraph:\s*hospitalOfficeNavigationGraph/, 'hospital theme should attach its navigation graph')
assert.match(themeSource, /enableNavigationMovement:\s*false/, 'hospital theme should disable the legacy graph movement model')
assert.match(themeSource, /mapDefinition:\s*hospitalOfficeV2Map/, 'hospital theme should use the v2 map runtime definition')

const mapRuntimeSource = fs.readFileSync(mapRuntimeFile, 'utf8')
const hospitalMapSource = fs.readFileSync(hospitalMapFile, 'utf8')
const hospitalMask = JSON.parse(fs.readFileSync(hospitalMaskFile, 'utf8'))
assert.match(mapRuntimeSource, /walkablePolygons/, 'map runtime should model walkable polygons')
assert.match(mapRuntimeSource, /collisionPolygons/, 'map runtime should model collision polygons')
assert.match(mapRuntimeSource, /findWaypointPath/, 'map runtime should provide waypoint pathfinding')
assert.match(mapRuntimeSource, /resolveMapPath/, 'map runtime should resolve role docks into movement paths')
assert.match(mapRuntimeSource, /segmentIntersectsPolygon/, 'map runtime should detect obstacle crossings for region routes')
assert.match(mapRuntimeSource, /findRegionPath/, 'map runtime should route through walkable region candidates instead of hand-drawn lines')
assert.match(mapRuntimeSource, /getOccludersForCharacterBounds/, 'map runtime should expose body-bounds occluders that visually cover an agent')
assert.match(mapRuntimeSource, /export function getPolygonBottomY/, 'map runtime should expose occluder bottom depth for consistent 2.5D ordering')
assert.match(mapRuntimeSource, /footPoint\.y < getPolygonBottomY\(occluder\)/, 'foreground occlusion should only apply while the foot anchor is above the occluder bottom edge')
assert.match(mapRuntimeSource, /smoothPath/, 'map runtime should remove unnecessary region path corners')
assert.match(mapRuntimeSource, /isPathWalkable/, 'map runtime should expose path validation against exact mask polygons')
assert.match(mapRuntimeSource, /resolveSemanticDock/, 'map runtime should resolve role docks to valid walkable semantic targets')
assert.match(hospitalMapSource, /hospitalOfficeV2Map/, 'hospital v2 map should export a stable map definition')
assert.match(hospitalMapSource, /hospitalOfficeV2Mask/, 'hospital v2 map should use the selected pixel-derived contour mask')
assert.match(hospitalMapSource, /roleDocks:[\s\S]*main:[\s\S]*coordinator:[\s\S]*researcher:[\s\S]*builder:[\s\S]*tester:[\s\S]*writer:[\s\S]*gateway_sre:[\s\S]*frontdesk:[\s\S]*fallback:/, 'hospital v2 map should define role-specific docks')
assert.match(hospitalMapSource, /customDocks:[\s\S]*custom-triage-desk[\s\S]*custom-imaging-review[\s\S]*custom-treatment-review/, 'hospital v2 map should distribute custom unknown agents across multiple safe docks')
assert.match(hospitalMapSource, /researcher: \{ id: 'dock-researcher', x: 1600, y: 540, waypointId: 'treatment-door-inside'[\s\S]*label: 'Treatment \/ Procedure Room'/, 'researcher should work in the Treatment / Procedure Room')
assert.doesNotMatch(hospitalMapSource, /researcher: \{ id: 'dock-researcher', x: 2882, y: 562, waypointId: 'lab-door-inside'/, 'researcher should not use the old laboratory dock')
assert.match(hospitalMapSource, /builder: \{ id: 'dock-builder', x: 2320, y: 562, waypointId: 'imaging-door-inside'[\s\S]*label: 'Imaging Department'/, 'builder should work in Imaging Department instead of sharing Equipment Monitoring with SRE')
assert.doesNotMatch(hospitalMapSource, /builder: \{ id: 'dock-builder', x: 3250, y: 1120, waypointId: 'monitoring-door-inside'/, 'builder dock should not be placed in the SRE monitoring room')
assert.match(mapRuntimeSource, /visualMode\?: 'standing' \| 'desk' \| 'seated'/, 'map docks should carry semantic work-pose metadata for hospital stations')
assert.match(hospitalMapSource, /main:[\s\S]*visualMode: 'desk'[\s\S]*builder:[\s\S]*visualMode: 'desk'[\s\S]*frontdesk:[\s\S]*visualMode: 'desk'/, 'hospital workstation docks should declare desk visual mode instead of rendering every role as standing')
assert.match(hospitalMapSource, /edges:[\s\S]*from:[\s\S]*to:/, 'hospital v2 map should define waypoint edges for pathfinding')
assert.match(hospitalMapSource, /door-outside/, 'hospital v2 map should include door-outside waypoints to avoid direct wall-crossing routes')
assert.match(hospitalMapSource, /door-inside/, 'hospital v2 map should include door-inside waypoints before room docks')
assert.doesNotMatch(hospitalMapSource, /registration-desk-blocker|registration-counter-occluder/, 'hospital v2 map should not contain guessed calibration regions')
assert.equal(hospitalMask.source.method, 'pixel-connected-components-boundary-contours', 'hospital mask should come from exact pixel contour extraction')
assert.equal(hospitalMask.source.width, 3840, 'hospital mask should match the 4K background width')
assert.equal(hospitalMask.source.height, 2160, 'hospital mask should match the 4K background height')
assert.equal(hospitalMask.source.minArea, 1024, 'hospital mask should use the selected min1024 contour extraction')
assert.equal(hospitalMask.source.simplifyTolerance, 4, 'hospital mask should use the selected contour simplification tolerance')
assert.equal(hospitalMask.walkablePolygons.length, 21, 'hospital mask should preserve the latest user-exported walkable contour count')
assert.equal(hospitalMask.collisionPolygons.length, 264, 'hospital mask should preserve the latest user-exported blocked contour count')
assert.equal(hospitalMask.occluders.length, 53, 'hospital mask should preserve the latest user-exported occluder contour count')
assert.match(hospitalMapSource, /semanticDocks/, 'hospital v2 map should define semantic role target areas instead of relying only on stale route points')
for (const role of ['main', 'coordinator', 'researcher', 'builder', 'tester', 'writer', 'gateway_sre', 'frontdesk']) {
  const semanticIdPrefix = role === 'gateway_sre' ? 'semantic-sre-' : `semantic-${role.replace('_', '-')}-`
  assert.match(
    hospitalMapSource,
    new RegExp(`${role}: \\[[\\s\\S]*?id: '${semanticIdPrefix}[^']+'`),
    `${role} should have at least one user-exported semantic hospital dock`,
  )
}
assert.match(hospitalMapSource, /id: 'center', x: 1920, y: 1341/, 'hospital v2 map should keep the central hall anchor on the public-floor corridor')
assert.match(hospitalMapSource, /id: 'entrance', x: 1920, y: 1860/, 'entrance waypoint should be projected onto the exact walkable mask')
assert.match(hospitalMapSource, /id: 'general-door-outside', x: 760, y: 900/, 'general route should approach the actual doorway from the outside corridor')
assert.match(hospitalMapSource, /id: 'general-door-inside', x: 706, y: 876/, 'general route should dock at the nearest exact walkable point inside the room')
assert.match(hospitalMapSource, /main: \{ id: 'dock-main', x: 585, y: 570/, 'main dock should be projected to the nearest exact walkable consultation workstation point')
assert.match(hospitalMapSource, /gateway_sre: \{ id: 'dock-sre', x: 3099, y: 1118/, 'SRE dock should stay in the equipment monitoring room')

if (process.platform === 'win32') {
  const hospitalImageSize = execFileSync('powershell', [
    '-NoProfile',
    '-Command',
    `Add-Type -AssemblyName System.Drawing; $img=[System.Drawing.Image]::FromFile('${hospitalImageFile.replaceAll("'", "''")}'); "$($img.Width)x$($img.Height)"; $img.Dispose()`,
  ], { encoding: 'utf8' }).trim()
  assert.equal(hospitalImageSize, '3840x2160', 'hospital map coordinates should match the 4K background asset')
}

for (const spriteId of ['hospital-main', 'hospital-coordinator', 'hospital-researcher', 'hospital-builder', 'hospital-tester', 'hospital-writer', 'hospital-sre', 'hospital-frontdesk', 'hospital-assistant']) {
  for (const view of ['front', 'side', 'back', 'walk-front', 'walk-side', 'walk-back']) {
    assert.ok(fs.existsSync(path.join(hospitalAgentViewsDir, `${spriteId}-${view}.png`)), `${spriteId}-${view}.png should exist`)
  }
  for (let frame = 0; frame < 4; frame += 1) {
    assert.ok(fs.existsSync(path.join(hospitalAgentViewsDir, `${spriteId}-walk-side-${frame}.png`)), `${spriteId}-walk-side-${frame}.png should exist`)
    assert.ok(fs.existsSync(path.join(hospitalAgentViewsDir, `${spriteId}-walk-front-${frame}.png`)), `${spriteId}-walk-front-${frame}.png should exist`)
    assert.ok(fs.existsSync(path.join(hospitalAgentViewsDir, `${spriteId}-walk-back-${frame}.png`)), `${spriteId}-walk-back-${frame}.png should exist`)
  }
}

for (const iconName of ['case-card-active', 'report-completed', 'waiting-user', 'verified', 'alert', 'executing', 'researching', 'testing', 'writing', 'coordinating', 'gateway-health', 'queued-paused']) {
  assert.ok(fs.existsSync(path.join(hospitalIconsDir, `${iconName}.png`)), `${iconName}.png should exist`)
}

for (const spriteId of ['finance-main', 'finance-coordinator', 'finance-researcher', 'finance-builder', 'finance-tester', 'finance-writer', 'finance-sre', 'finance-frontdesk']) {
  for (const view of ['front', 'side', 'back', 'walk-front', 'walk-side', 'walk-back']) {
    assert.ok(fs.existsSync(path.join(financeAgentViewsDir, `${spriteId}-${view}.png`)), `${spriteId}-${view}.png should exist`)
  }
  for (let frame = 0; frame < 4; frame += 1) {
    assert.ok(fs.existsSync(path.join(financeAgentViewsDir, `${spriteId}-walk-side-${frame}.png`)), `${spriteId}-walk-side-${frame}.png should exist`)
  }
  for (let frame = 0; frame < 2; frame += 1) {
    assert.ok(fs.existsSync(path.join(financeAgentViewsDir, `${spriteId}-walk-front-${frame}.png`)), `${spriteId}-walk-front-${frame}.png should exist`)
  }
  for (let frame = 0; frame < 3; frame += 1) {
    assert.ok(fs.existsSync(path.join(financeAgentViewsDir, `${spriteId}-walk-back-${frame}.png`)), `${spriteId}-walk-back-${frame}.png should exist`)
  }
  assert.ok(!fs.existsSync(path.join(financeAgentViewsDir, `${spriteId}-walk-side-4.png`)), `${spriteId}-walk-side-4.png should not be exported from the old five-frame board`)
}

const stateSource = fs.readFileSync(stateFile, 'utf8')
const charactersSource = fs.readFileSync(charactersFile, 'utf8')
assert.match(charactersSource, /FINANCE_WALK_ANIMATION_PIXELS_PER_CYCLE\s*=\s*44/, 'finance reference agents should use a balanced distance-based gait cycle to avoid rapid frame jitter without freezing feet')
assert.match(stateSource, /navigationPath/, 'OfficeState should support pixel navigation paths')
assert.match(stateSource, /routeAgentByNavigationGraph/, 'OfficeState should route finance agents through the graph')
assert.match(stateSource, /routeAgentByMapDefinition/, 'OfficeState should route hospital agents through the v2 map runtime')
assert.match(stateSource, /resolveMapPath/, 'OfficeState should ask map runtime for hospital movement paths')
assert.match(stateSource, /findLocalAgentPatrolTarget\(map, from, ch\.id \+ \(tool\?\.length \?\? 0\)\)/, 'active hospital agents should use safe local map movement if a semantic target is blocked by calibrated obstacles')
assert.match(stateSource, /ch\.coordinateSpace !== 'reference-image' \|\| !isAgentPointWalkable/, 'hospital active routing should migrate stale tile-world agents before resolving map paths')
assert.match(stateSource, /positionCoreAgentAtMapDock/, 'OfficeState should place inactive hospital core agents on calibrated map docks')
assert.match(stateSource, /routeIdleCoreAgentByMapDefinition/, 'OfficeState should let hospital idle core agents patrol on the calibrated map')
assert.match(stateSource, /ch\.coordinateSpace !== 'reference-image' \|\| !isAgentPointWalkable\(map, \{ x: ch\.x, y: ch\.y \}\)/, 'hospital idle core agents should only be reset to docks when their footprint is stale or invalid')
assert.match(stateSource, /findRegionPath\(map, \{ x: ch\.x, y: ch\.y \}, patrolTarget\)/, 'hospital idle patrol should move through exact map-region paths instead of tile-world routes')
assert.match(stateSource, /ch\.visualMode = resolved\?\.dock\.visualMode \?\? 'standing'/, 'active hospital map routing should apply semantic dock visual mode')
assert.match(stateSource, /ch\.visualMode = dock\.visualMode \?\? 'standing'/, 'hospital map dock placement should apply semantic dock visual mode')
assert.match(stateSource, /ch\.visualMode = patrolTarget\.visualMode \?\? 'standing'/, 'hospital idle patrol targets should apply semantic dock visual mode')
assert.match(mapRuntimeSource, /segmentStaysInsideWalkable/, 'map runtime should validate every direct travel segment against the walkable mask, not just its endpoints')
assert.match(mapRuntimeSource, /segmentStaysInsideWalkable\(map, a, b\)/, 'direct travel should stay inside the exact walkable mask to avoid mid-path reset teleports')
assert.match(mapRuntimeSource, /SEGMENT_WALKABLE_SAMPLE_STEP_PX/, 'map runtime should sample long path segments against the exact mask so connected walkable regions remain routable')
assert.match(mapRuntimeSource, /isAgentPointWalkable/, 'map runtime should validate the character footprint, not only the foot-center point')
assert.match(mapRuntimeSource, /isAgentPathWalkable/, 'map runtime should validate the whole agent footprint along every movement segment')
assert.match(mapRuntimeSource, /findLocalAgentPatrolTarget/, 'map runtime should provide a safe local patrol target when room-to-room routing is blocked by calibrated obstacles')
assert.match(stateSource, /isAgentPathWalkable\(map, \[\{ x: ch\.x, y: ch\.y \}, \.\.\.ch\.mapPath\]\)/, 'hospital walkers should stop and replan instead of following a stale unsafe path through walls or furniture')
assert.doesNotMatch(mapRuntimeSource, /segmentStaysInsidePolygon\(a, b, polygon\)/, 'map runtime should not require a path segment to remain inside one polygon because the hospital mask has multiple connected contours')
assert.match(stateSource, /positionGatewaySreAtMapDock/, 'hospital gateway SRE should be pinned to the map dock instead of tile patrol logic')
assert.match(stateSource, /findNearestAgentWalkablePoint\(this\.theme\.mapDefinition, node, 180\) \?\? node/, 'hospital system-role initial placement should snap to the nearest agent-safe footprint point')
assert.match(stateSource, /const safeDock = findNearestAgentWalkablePoint\(this\.theme\.mapDefinition!, dock, 180\) \?\? dock/, 'hospital gateway SRE updates should keep the system role on an agent-safe footprint point')
assert.match(stateSource, /if \(this\.theme\.mapDefinition\)[\s\S]*positionGatewaySreAtMapDock/, 'map-definition themes should keep gateway SRE in source-image coordinates')
assert.match(stateSource, /getNavigationRoleKeyForCharacter/, 'OfficeState should resolve role-specific navigation dock targets')
assert.match(stateSource, /isCustomFallbackAgent\(ch\)[\s\S]*resolveCustomMapPath/, 'map-definition themes should route custom fallback agents to stable custom docks')
assert.match(stateSource, /pickCustomSafeDock\(graph, ch\.agentCanonicalId \?\? ch\.label\)/, 'navigation-graph themes should route custom fallback agents to stable custom docks')
assert.match(stateSource, /pickRoleSafeDock/, 'OfficeState should pick role-specific docks before room fallback docks')
assert.match(stateSource, /roleRoomTargets\.fallback/, 'OfficeState should route unknown dynamic OpenClaw agents to the theme fallback room when available')
assert.match(stateSource, /getAgentRoleKey\(ch: Character\)/, 'OfficeState should resolve adaptive role keys from system role, visual profile, and legacy sprite ids')
assert.match(stateSource, /const roleKey = this\.getAgentRoleKey\(ch\)[\s\S]*if \(roleKey && roleKey !== 'fallback'\)/, 'OfficeState should route from profile role before falling back to label heuristics')
assert.match(stateSource, /if \(roleKey\) return roleKey/, 'OfficeState should preserve fallback role identity for navigation docks')
assert.match(stateSource, /getNavigationNodes/, 'OfficeState should choose navigation starts from all graph nodes, including room branch nodes')
assert.match(stateSource, /nearestNavigationGraphNode/, 'OfficeState should avoid jumping from room interiors directly to the main loop')
assert.match(stateSource, /coordinateSpace = 'reference-image'/, 'finance navigation agents should be marked as source-image anchored')
assert.match(stateSource, /positionGatewaySreAtNavigationDataCenter/, 'finance gateway SRE should be pinned to the navigation data center')
assert.match(stateSource, /if \(!this\.theme\.mapDefinition && this\.theme\.navigationGraph\)[\s\S]*positionGatewaySreAtNavigationDataCenter/, 'legacy navigation themes should not use tile patrol logic for gateway SRE placement')
assert.match(stateSource, /clearNavigationMovement/, 'OfficeState should centrally clear stale navigation paths')
assert.match(stateSource, /!tool[\s\S]*clearNavigationMovement/, 'clearing the current tool should stop stale navigation movement')
assert.match(stateSource, /!active[\s\S]*clearNavigationMovement/, 'marking an agent inactive should stop stale navigation movement')
assert.match(stateSource, /!active[\s\S]*clearNavigationMovement\(ch\)[\s\S]*ch\.state = CharacterState\.IDLE/, 'marking an agent inactive should leave it in idle instead of walking with an empty path')
assert.match(stateSource, /if \(this\.routeAgentByMapDefinition\(ch, tool\)\) return[\s\S]*if \(this\.theme\.mapDefinition\) return[\s\S]*if \(this\.routeAgentByNavigationGraph\(ch, tool\)\) return/, 'map-definition hospital themes must never fall back to legacy tile-world routing that ignores the calibrated mask')

const pageSource = fs.readFileSync(pageFile, 'utf8')
assert.match(pageSource, /showNavigationDebug/, 'pixel office page should expose navigation debug overlay state')
assert.match(pageSource, /isWalkable/, 'pixel office debug state should expose whether each reference-image character foot point is inside the calibrated walkable mask')
assert.match(pageSource, /isAgentWalkable/, 'pixel office debug state should expose whether each character footprint is inside the calibrated walkable mask')
assert.match(pageSource, /occluderIds/, 'pixel office debug state should expose which occluders currently cover each reference-image character')
assert.match(pageSource, /currentPath/, 'pixel office debug state should expose the current path points for manual movement verification')
assert.match(pageSource, /footPoint/, 'pixel office debug state should expose the exact foot point used for visual grounding')
assert.match(pageSource, /canonicalId:\s*ch\.agentCanonicalId/, 'pixel office debug state should expose the canonical adaptive agent id')
assert.match(pageSource, /roleKey:\s*ch\.agentRoleKey/, 'pixel office debug state should expose the adaptive role key used for rooms and sprites')
assert.match(pageSource, /profileReason:\s*ch\.agentVisualProfileReason/, 'pixel office debug state should expose why the adaptive visual profile was selected')
assert.match(pageSource, /kind:\s*getDebugCharacterKind\(ch\)/, 'pixel office debug state should classify core agents separately from pets, subagents, and system roles')
assert.match(pageSource, /updatePixelOfficeDebugState\(office, officeThemeId, agents\)/, 'pixel office debug state should be refreshed from the live office state every render frame')
assert.match(pageSource, /showNavigationEditor/, 'pixel office page should expose temporary navigation editor state')
assert.match(pageSource, /showMapCalibrationPanel/, 'pixel office page should expose the v2 map calibration panel')
assert.match(pageSource, /mapCalibrationDraft/, 'map calibration should keep an editable local draft')
assert.match(pageSource, /draggedMapCalibrationPoint/, 'map calibration should track the dragged waypoint or dock')
assert.match(pageSource, /cloneMapDefinition/, 'map calibration should clone the immutable theme map before editing')
assert.match(pageSource, /findMapCalibrationPointNearPoint/, 'map calibration should hit-test waypoints and role docks in source-image pixels')
assert.match(pageSource, /updateMapCalibrationDraftPoint/, 'map calibration should update waypoint and dock coordinates while dragging')
assert.match(pageSource, /mapCalibrationHoverPoint/, 'map calibration should display the current source-image pixel coordinate')
assert.match(pageSource, /源图坐标/, 'map calibration panel should label source-image coordinates to avoid screenshot-based tuning')
assert.match(pageSource, /mapCalibrationLayer/, 'map calibration should expose a selected region editing layer')
assert.match(pageSource, /pendingMapPolygonPoints/, 'map calibration should keep in-progress polygon vertices before committing')
assert.match(pageSource, /appendMapCalibrationPolygonPoint/, 'map calibration should add source-image vertices to the active polygon draft')
assert.match(pageSource, /commitMapCalibrationPolygon/, 'map calibration should commit polygon drafts into walkable, blocked, or occluder layers')
assert.match(pageSource, /可走|阻挡|遮挡/, 'map calibration panel should expose walkable, blocked, and occluder region modes')
assert.match(pageSource, /navigationDraft/, 'temporary navigation editor should keep a local draft')
assert.match(pageSource, /mouseToReferenceBasePixel/, 'temporary navigation editor should convert screen coordinates back to source image pixels')
assert.match(pageSource, /exportNavigationDraft/, 'temporary navigation editor should export adjusted source-image coordinates')
assert.match(pageSource, /exportMapDefinition/, 'map calibration panel should export the v2 map definition')
assert.match(pageSource, /mapDefinitionOverride/, 'map calibration should render from the edited map draft without changing source config')
assert.match(pageSource, /navigationGraphOverride/, 'temporary navigation editor should render from the edited draft without changing source config')
assert.doesNotMatch(pageSource, /current\) => current \?\? cloneMapDefinition/, 'opening map calibration should not reuse stale local drafts from an older map version')
assert.doesNotMatch(pageSource, />\s*编辑导航\s*</, 'temporary navigation editor should be hidden from the normal UI')
assert.match(pageSource, /syncCurrentAgentsToOffice/, 'theme changes should replay the current agent list into the new OfficeState')
assert.match(pageSource, /syncCurrentAgentsToOffice\(\)[\s\S]*}, \[officeReady, officeThemeId/, 'agent replay should run after the selected office theme finishes loading')
assert.match(pageSource, /activeOfficeTheme\.referenceAgentSpriteBasePath/, 'sprite loading should use the selected theme sprite directory')
assert.match(pageSource, /activeOfficeTheme\.referenceAgentSpriteNames/, 'sprite loading should use the selected theme sprite list')
assert.match(pageSource, /tryLoadFrame\(frame \+ 1\)/, 'sprite loading should discover all contiguous numbered finance walk frames')
assert.match(pageSource, /walk-\$\{view\}-\$\{frame\}/, 'sprite loading should load numbered finance walk frames for each view')
assert.match(pageSource, /loadWalkFrames\('side'[\s\S]*loadWalkFrames\('front'[\s\S]*loadWalkFrames\('back'/, 'sprite loading should discover side, front, and back finance walk frame sequences')

const stateRoleTargets = [
  ['main', 'coordinator-command'],
  ['coordinator', 'coordinator-command'],
  ['researcher', 'research-analysis'],
  ['builder', 'trading-engineering'],
  ['writer', 'report-writing'],
  ['tester', 'risk-testing'],
  ['gateway_sre', 'data-center'],
]
for (const [role, room] of stateRoleTargets) {
  assert.match(stateSource, new RegExp(`${role}[\\s\\S]*${room}`), `${role} should route to ${room}`)
}
assert.match(charactersSource, /completedNavigationPath/, 'navigation movement should complete without snapping back to tile center')
assert.match(charactersSource, /if \(completedNavigationPath\) \{[\s\S]*if \(ch\.isActive\)/, 'completed reference-image paths should finish before tile-world center snapping runs')
assert.doesNotMatch(charactersSource, /ch\.moveProgress = \(ch\.moveProgress \+ dt \* 5\) % 1/, 'navigation movement should not use path progress as a fast animation phase')
assert.match(charactersSource, /walkAnimationPhase/, 'navigation movement should advance a dedicated walk animation phase')
assert.match(charactersSource, /FINANCE_WALK_ANIMATION_PIXELS_PER_CYCLE/, 'finance walking should use a named, slower distance-based animation cadence')

const rendererSource = fs.readFileSync(rendererFile, 'utf8')
const agentSpriteResolverSource = fs.readFileSync(agentSpriteResolverFile, 'utf8')
const referenceViewportSource = fs.readFileSync(referenceViewportFile, 'utf8')
assert.match(rendererSource, /renderNavigationDebugOverlay/, 'renderer should draw navigation debug overlay')
assert.match(rendererSource, /referenceImageScale/, 'reference-image anchored agents should use the rendered background scale')
assert.match(rendererSource, /coordinateSpace === 'reference-image'/, 'renderer should not treat finance source-image coordinates as tile-world coordinates')
assert.match(rendererSource, /resolveThemeAgentSpriteId/, 'renderer should delegate active-theme role sprite resolution to the shared resolver')
assert.match(agentSpriteResolverSource, /LEGACY_AGENT_PROFILE_ROLE_KEYS/, 'theme sprite resolver should translate legacy runtime profiles through the shared adaptive profile role table')
assert.match(agentSpriteResolverSource, /resolveThemeProfile\(themeProfiles, 'fallback'\)/, 'theme sprite resolver should use fallback only after role and legacy profile resolution')
assert.match(referenceViewportSource, /FINANCE_REFERENCE_AGENT_SCALE = 1\.3/, 'finance reference agents should render larger without changing navigation anchors')
assert.match(referenceViewportSource, /HOSPITAL_REFERENCE_AGENT_SCALE = 0\.80/, 'hospital reference agents should render larger while preserving the final room scale')
assert.match(referenceViewportSource, /mode:\s*'cover' \| 'contain' \| 'stretch' = 'cover'/, 'reference viewport should support full-image stretch mode for uniform office display')
assert.match(referenceViewportSource, /sourceScaleX[\s\S]*sourceScaleY/, 'reference viewport should expose separate x/y scales for stretched full-image mapping')
assert.match(referenceViewportSource, /startsWith\('finance-'\)/, 'larger reference-agent scale should stay scoped to finance sprites')
assert.match(referenceViewportSource, /startsWith\('hospital-'\)/, 'hospital reference-agent scale should stay scoped to hospital sprites')
assert.match(referenceViewportSource, /computeReferenceViewport/, 'reference backgrounds should use a shared viewport scaler')
assert.match(pageSource, /computeReferenceViewport/, 'page overlays and hit testing should use the same reference viewport scaler as the canvas renderer')
assert.match(rendererSource, /computeReferenceViewport/, 'canvas renderer should use the shared reference viewport scaler')
assert.match(pageSource, /PIXEL_OFFICE_GENERATED_ASSET_VERSION/, 'generated pixel-office art should carry an explicit version so stale browser origins do not reuse old sprites')
assert.match(pageSource, /withPixelOfficeAssetVersion\(activeOfficeTheme\.referenceBaseImagePath\)/, 'reference backgrounds should be requested with the current generated asset version')
assert.match(pageSource, /withPixelOfficeAssetVersion\(`\$\{spriteBasePath\}\/\$\{name\}-\$\{view\}\.png`\)/, 'reference role sprites should be requested with the current generated asset version')
assert.match(pageSource, /withPixelOfficeAssetVersion\(`\$\{spriteBasePath\}\/\$\{name\}-walk-\$\{view\}-\$\{frame\}\.png`\)/, 'reference walk frames should be requested with the current generated asset version')
assert.doesNotMatch(rendererSource, /sideWalkUsesVerticalMotion/, 'reference-image side walking should not add renderer bob that makes sparse frames jitter')
assert.match(rendererSource, /walkFrontFrames/, 'renderer should support multi-frame finance front walking sprites')
assert.match(rendererSource, /sideWalkFrames/, 'renderer should support multi-frame finance side walking sprites')
assert.match(rendererSource, /walkBackFrames/, 'renderer should support multi-frame finance back walking sprites')
assert.doesNotMatch(rendererSource, /actionFrame % spriteSet\.walkSideFrames\.length/, 'horizontal walking should not cycle through incomplete side frame arrays')
assert.doesNotMatch(rendererSource, /walkFrameCount/, 'horizontal finance walking should not depend on side walk frame counts')
assert.match(rendererSource, /const footLift = isReferenceImageAgent \? 0 : Math\.max\(0, stepPhase\) \* 1\.8/, 'reference-image walking should keep the body baseline stable and let the sprite frames carry the gait')
assert.match(rendererSource, /walkAnimationPhase/, 'reference-image walking should select frames from dedicated animation phase instead of movement interpolation')
assert.match(rendererSource, /const referencePath = ch\.mapPath \?\? ch\.navigationPath/, 'reference-image agents should face the actual map path direction while walking')
assert.match(rendererSource, /const displayDir = isReferenceImageAgent && isWalking \? ch\.dir : pathDisplayDir/, 'reference-image walking should render from the actual movement direction stored on the character')
assert.match(rendererSource, /opaqueFootBottomOffset/, 'reference-image sprites should align their opaque feet to the source-map foot anchor')
assert.match(rendererSource, /isHospitalReferenceAgent/, 'hospital reference sprites should have hospital-specific facing and foot anchoring')
assert.match(rendererSource, /isReferenceMaskGuidePixel/, 'reference sprite bounds should ignore leftover green guide pixels from generated hospital masks')
assert.match(rendererSource, /hospitalFootContactOffset = isHospitalReferenceAgent \? 0 : Math\.max\(2, opaqueH \* 0\.030\)/, 'hospital reference sprites should treat the map coordinate as the exact foot anchor without an extra vertical offset')
assert.match(themeSource, /referenceAgentSideFacing:[\s\S]*'hospital-builder': 'right'[\s\S]*'hospital-coordinator': 'right'[\s\S]*'hospital-researcher': 'right'[\s\S]*'hospital-tester': 'right'/, 'hospital builder/coordinator/researcher/tester side sprites should be marked as right-facing so they do not inherit the main/writer flip rule')
assert.doesNotMatch(themeSource, /referenceAgentSideFacing:[\s\S]*'hospital-main': 'right'/, 'hospital main should keep the default left-facing side sprite rule verified in WebUI')
assert.doesNotMatch(themeSource, /referenceAgentSideFacing:[\s\S]*'hospital-writer': 'right'/, 'hospital writer should keep the default left-facing side sprite rule verified in WebUI')
assert.match(rendererSource, /const sideSpriteFacing = theme\?\.referenceAgentSideFacing\?\.\[spriteSet\.id\] \?\? 'left'/, 'reference side sprites should use explicit per-sprite facing metadata instead of one global guess')
assert.match(rendererSource, /sideSpriteFacing === 'right'[\s\S]*displayDir === Direction\.LEFT[\s\S]*displayDir === Direction\.RIGHT/, 'right-facing side sprites should flip only for left movement while default left-facing sprites flip for right movement')
assert.match(charactersSource, /REFERENCE_WALK_SPEED_FACTOR\s*=\s*1\.08/, 'reference-image walking speed should be brisk enough for visible hospital movement without racing across rooms')
assert.match(rendererSource, /referenceShadowCenterY/, 'reference-image character shadows should be anchored separately from grid-character shadows')
assert.match(rendererSource, /referenceShadowRadiusX/, 'reference-image character shadows should be smaller and flatter so feet visually press into the map')
assert.match(rendererSource, /referenceShadowTopY/, 'reference-image shadow should overlap the foot anchor so characters do not appear suspended above it')
assert.doesNotMatch(rendererSource, /occludeHeight/, 'reference-image agents should not draw synthetic rectangular desk shadows over the real hospital background')
assert.doesNotMatch(rendererSource, /rgba\(28,42,54,0\.72\)/, 'reference-image desk mode should not add an artificial rectangular occluder')
assert.match(rendererSource, /footContactY/, 'reference-image sprite drawing should use one explicit foot-contact Y shared with the shadow')
assert.match(rendererSource, /footContactY - imageH \+ opaqueFootBottomOffset \+ scale/, 'reference-image sprite feet should be drawn exactly onto the shadow foot contact point')
assert.doesNotMatch(rendererSource, /SIDE_STEP_FRAME_DISABLED_AGENT_IDS/, 'horizontal finance walking should not disable side frames and leave legs visually static')
assert.match(rendererSource, /displayDir === Direction\.LEFT \|\| displayDir === Direction\.RIGHT[\s\S]*sideWalkFrames\[sideActionFrame % sideWalkFrames\.length\]/, 'reference-image horizontal walking should cycle complete side walking frames')
assert.match(rendererSource, /getPatternFrame\(walkAnimationPhase, \[0, 1, 2\], sideWalkFrames\.length\)/, 'horizontal finance walking should step through available source poses without repeated hold frames')
assert.match(rendererSource, /ch\.state === CharacterState\.TYPE && ch\.isActive && !isWalking && !seated && !!spriteSet\.working/, 'active reference-image agents should not render working sprites while a movement path is still active')
assert.match(rendererSource, /const labelGap = isHospitalReferenceAgent[\s\S]*HOSPITAL_REFERENCE_LABEL_GAP_PX \* zoom[\s\S]*isReferenceImageAgent[\s\S]*Math\.max\(8, 5 \* coordScale\)/, 'reference-image agent labels should leave enough head clearance while hospital labels stay close to the head')
assert.match(rendererSource, /labelTopY = isHospitalReferenceAgent[\s\S]*footContactY - opaqueH - HOSPITAL_REFERENCE_LABEL_GAP_PX \* zoom/, 'hospital reference labels should anchor to the visible head bounds instead of floating above the full source frame')
assert.doesNotMatch(rendererSource, /sourceLegY/, 'horizontal finance walking should not cut source sprites into body and leg pieces')
assert.doesNotMatch(rendererSource, /drawPart\(/, 'horizontal finance walking should keep problem-role sprites intact while moving')
assert.match(rendererSource, /displayDir === Direction\.DOWN[\s\S]*frontWalkFrames\[frontActionFrame/, 'reference-image downward walking should render front walk frames')
assert.match(rendererSource, /displayDir === Direction\.UP[\s\S]*backWalkFrames\[backActionFrame/, 'reference-image upward walking should render back walk frames')
assert.doesNotMatch(rendererSource, /financeLegFrame/, 'reference-image walking should not split static upper body from animated lower body because it breaks two-leg gait')
assert.match(rendererSource, /agentSafeRadiusPx/, 'debug overlay should render agent safety radius')
assert.match(rendererSource, /mapDefinition\.collisionPolygons/, 'debug overlay should draw collision polygon overlays for region calibration')
assert.match(rendererSource, /mapDefinition\.occluders/, 'debug overlay should draw occluder polygon overlays for 2.5D calibration')
assert.match(rendererSource, /drawMapRouteNodes/, 'map debug overlay should keep old route nodes optional instead of always drawing misleading blue and green points')
assert.match(rendererSource, /const drawMapRouteNodes = false/, 'hospital map debug overlay should default to region masks, not stale hand-drawn route points')
assert.match(rendererSource, /const currentPath = ch\.mapPath \?\? ch\.navigationPath/, 'hospital map debug overlay should draw each character current path for route verification')
assert.match(rendererSource, /rgba\(236, 72, 153, 0\.88\)/, 'hospital map debug overlay should mark the next movement target distinctly from the foot point')
assert.match(rendererSource, /getOccludersForCharacterBounds/, 'renderer should query active occluders for the reference-image character body bounds')
assert.match(rendererSource, /getPolygonBottomY\(occluder\)/, 'renderer should sort occluder repaint layers by occluder bottom depth')
assert.match(rendererSource, /minY: ch\.y - opaqueH \/ coordScaleY/, 'renderer should test occlusion against the visible character body, not just the foot anchor')
assert.match(rendererSource, /renderReferenceOccluderMasks/, 'renderer should repaint source-image occluder regions above covered reference-image agents')
assert.match(rendererSource, /ctx\.clip\(\)/, 'renderer should clip foreground occluder repainting to exact mask contour polygons')
assert.match(rendererSource, /arc\(sx\(ch\.x\), sy\(ch\.y\)/, 'debug overlay should draw foot anchor circles')
assert.doesNotMatch(rendererSource, /for \(const point of ch\.navigationPath\)/, 'debug overlay should not draw stale agent navigation paths while graph is under review')
