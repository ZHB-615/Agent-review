import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const roomRegistry = fs.readFileSync(new URL('../../lib/pixel-office/rooms/roomRegistry.ts', import.meta.url), 'utf8')
const officeState = fs.readFileSync(new URL('../../lib/pixel-office/engine/officeState.ts', import.meta.url), 'utf8')
const renderer = fs.readFileSync(new URL('../../lib/pixel-office/engine/renderer.ts', import.meta.url), 'utf8')
const agentBridge = fs.readFileSync(new URL('../../lib/pixel-office/agentBridge.ts', import.meta.url), 'utf8')
const agentVisualProfile = fs.readFileSync(new URL('../../lib/pixel-office/agentVisualProfile.ts', import.meta.url), 'utf8')
const officeThemes = fs.readFileSync(new URL('../../lib/pixel-office/themes/officeThemes.ts', import.meta.url), 'utf8')
const hospitalMap = fs.readFileSync(new URL('../../lib/pixel-office/map/hospitalOfficeV2Map.ts', import.meta.url), 'utf8')

const THEME_CONST_NAMES = {
  REFERENCE_BASE_WALKABLE_RECTS: 'referenceWalkableRects',
  REFERENCE_BASE_WALKABLE_TILES: 'referenceWalkableTiles',
  REFERENCE_BASE_COLLISION_RECTS: 'referenceCollisionRects',
  REFERENCE_BASE_BODY_MARGIN_BLOCK_TILES: 'referenceBodyMarginBlockTiles',
  MEETING_SPAWN_POINTS: 'meetingSpawnPoints',
}

function constBlock(source, name) {
  const actualName = THEME_CONST_NAMES[name] ?? name
  const match = source.match(new RegExp(`(?:const ${actualName}[^=]*=|${actualName}:) \\[[\\s\\S]*?\\](?: as const)?`))
  assert.ok(match, `missing ${name}`)
  return match[0]
}

function parseTiles(source) {
  return [...source.matchAll(/\{ col:\s*(\d+),\s*row:\s*(\d+)(?:,[^}]*)? \}/g)]
    .map((match) => ({ col: Number(match[1]), row: Number(match[2]) }))
}

function parseRects(source) {
  return [...source.matchAll(/\{ col:\s*(\d+),\s*row:\s*(\d+),\s*w:\s*(\d+),\s*h:\s*(\d+) \}/g)]
    .map((match) => ({ col: Number(match[1]), row: Number(match[2]), w: Number(match[3]), h: Number(match[4]) }))
}

function parseWorkPoints(source) {
  return [...source.matchAll(/\{ roomId: '([^']+)', col: (\d+), row: (\d+), facingDir: DIR\.([A-Z]+), label: '([^']+)'/g)]
    .map((match) => ({
      roomId: match[1],
      col: Number(match[2]),
      row: Number(match[3]),
      facingDir: match[4],
      label: match[5],
    }))
}

function expandTilesFromAreas(areaBlock) {
  const tiles = new Set()
  for (const area of [...areaBlock.matchAll(/\{ minCol:\s*(\d+),\s*maxCol:\s*(\d+),\s*minRow:\s*(\d+),\s*maxRow:\s*(\d+) \}/g)]) {
    const minCol = Number(area[1])
    const maxCol = Number(area[2])
    const minRow = Number(area[3])
    const maxRow = Number(area[4])
    for (let row = minRow; row <= maxRow; row++) {
      for (let col = minCol; col <= maxCol; col++) tiles.add(`${col},${row}`)
    }
  }
  return tiles
}

function profileIdleAreaBlock(profileId) {
  const match = officeState.match(new RegExp(`'${profileId}': \\[([\\s\\S]*?)\\],\\n\\s*(?:'|})`))
  assert.ok(match, `missing idle patrol areas for ${profileId}`)
  return match[1]
}

function profileIdleRoute(profileId) {
  const routesBlock = officeState.match(/const CORE_AGENT_IDLE_PATROL_ROUTES[\s\S]*?\n}\n/)
  assert.ok(routesBlock, 'missing CORE_AGENT_IDLE_PATROL_ROUTES')
  const match = routesBlock[0].match(new RegExp(`'${profileId}': \\[([\\s\\S]*?)\\],\\n\\s*(?:'agent-|})`))
  assert.ok(match, `missing idle patrol route for ${profileId}`)
  return parseTiles(match[1])
}

function buildReferenceBlockedTiles() {
  const blocked = new Set()
  for (let row = 0; row < 21; row++) {
    for (let col = 0; col < 29; col++) blocked.add(`${col},${row}`)
  }
  for (const rect of parseRects(constBlock(officeThemes, 'REFERENCE_BASE_WALKABLE_RECTS'))) {
    for (let row = rect.row; row < rect.row + rect.h; row++) {
      for (let col = rect.col; col < rect.col + rect.w; col++) blocked.delete(`${col},${row}`)
    }
  }
  for (const tile of parseTiles(constBlock(officeThemes, 'REFERENCE_BASE_WALKABLE_TILES'))) {
    blocked.delete(`${tile.col},${tile.row}`)
  }
  for (const rect of parseRects(constBlock(officeThemes, 'REFERENCE_BASE_COLLISION_RECTS'))) {
    for (let row = rect.row; row < rect.row + rect.h; row++) {
      for (let col = rect.col; col < rect.col + rect.w; col++) blocked.add(`${col},${row}`)
    }
  }
  for (const tile of parseTiles(constBlock(officeThemes, 'REFERENCE_BASE_BODY_MARGIN_BLOCK_TILES'))) {
    blocked.add(`${tile.col},${tile.row}`)
  }
  return blocked
}

function hasPath(start, end, blocked) {
  const maxCol = 28
  const maxRow = 20
  if (blocked.has(`${start.col},${start.row}`) || blocked.has(`${end.col},${end.row}`)) return false
  const queue = [start]
  const seen = new Set([`${start.col},${start.row}`])
  while (queue.length > 0) {
    const current = queue.shift()
    if (current.col === end.col && current.row === end.row) return true
    for (const next of [
      { col: current.col, row: current.row - 1 },
      { col: current.col, row: current.row + 1 },
      { col: current.col - 1, row: current.row },
      { col: current.col + 1, row: current.row },
    ]) {
      if (next.col < 0 || next.col > maxCol || next.row < 0 || next.row > maxRow) continue
      const key = `${next.col},${next.row}`
      if (seen.has(key) || blocked.has(key)) continue
      seen.add(key)
      queue.push(next)
    }
  }
  return false
}

test('places coordinator at the left meeting room command terminal', () => {
  assert.match(
    agentVisualProfile,
    /coordinator:\s*\{ profileId:\s*'coordinator',\s*roleKey:\s*'coordinator',\s*spriteId:\s*'agent-lounge-blue',\s*roomKey:\s*'meeting',\s*roomId:\s*'meeting'/,
  )
  assert.match(
    roomRegistry,
    /roomId:\s*'meeting',\s*col:\s*4,\s*row:\s*12,\s*facingDir:\s*DIR\.UP,\s*label:\s*'meeting-command-terminal',\s*visualMode:\s*'seated',\s*visualOffsetX:\s*10,\s*visualOffsetY:\s*12/,
  )
  assert.match(
    officeThemes,
    /'agent-lounge-blue':\s*\{ roomId:\s*'meeting',\s*label:\s*'meeting-command-terminal' \}/,
  )
})

test('blocks the reception desk surface for every agent', () => {
  const walkableTiles = constBlock(officeThemes, 'REFERENCE_BASE_WALKABLE_TILES')
  const bodyMarginBlockTiles = constBlock(officeThemes, 'REFERENCE_BASE_BODY_MARGIN_BLOCK_TILES')
  for (const tile of [
    { col: 4, row: 11 },
    { col: 14, row: 18 },
  ]) {
    const pattern = new RegExp(`\\{ col:\\s*${tile.col},\\s*row:\\s*${tile.row} \\}`)
    assert.doesNotMatch(walkableTiles, pattern)
    assert.match(bodyMarginBlockTiles, pattern)
  }
  assert.doesNotMatch(
    roomRegistry,
    /col:\s*14,\s*row:\s*18/,
  )
  assert.doesNotMatch(
    constBlock(officeThemes, 'MEETING_SPAWN_POINTS'),
    /\{ col:\s*4,\s*row:\s*11/,
  )
})

test('places main centered in front of the research desk facing outward', () => {
  assert.match(
    roomRegistry,
    /roomId:\s*'research',\s*col:\s*11,\s*row:\s*10,\s*facingDir:\s*DIR\.DOWN,\s*label:\s*'research-main-desk-front',\s*visualMode:\s*'seated',\s*visualOffsetX:\s*8,\s*visualOffsetY:\s*2/,
  )
  assert.match(
    officeThemes,
    /'agent-main-blue':\s*\{ roomId:\s*'research',\s*label:\s*'research-main-desk-front' \}/,
  )
})

test('places researcher at the upper research workstation facing the computer', () => {
  assert.match(
    roomRegistry,
    /roomId:\s*'research',\s*col:\s*11,\s*row:\s*6,\s*facingDir:\s*DIR\.UP,\s*label:\s*'researcher-upper-workbench-computer',\s*visualMode:\s*'standing',\s*referenceWorldX:\s*188\.5,\s*referenceWorldY:\s*115\.5/,
  )
  assert.match(
    officeThemes,
    /'agent-lab-green':\s*\{ roomId:\s*'research',\s*label:\s*'researcher-upper-workbench-computer' \}/,
  )
})

test('uses reference-base world coordinates for precise researcher visual placement', () => {
  assert.match(roomRegistry, /referenceWorldX\?:\s*number/)
  assert.match(roomRegistry, /referenceWorldY\?:\s*number/)
  assert.match(officeState, /referenceWorldX:\s*workPoint\.referenceWorldX/)
  assert.match(officeState, /referenceWorldY:\s*workPoint\.referenceWorldY/)
  assert.match(
    officeState,
    /if \(workPoint\.referenceWorldX !== undefined && workPoint\.referenceWorldY !== undefined\) \{[\s\S]*?ch\.x = workPoint\.referenceWorldX[\s\S]*?ch\.y = workPoint\.referenceWorldY/,
  )
  assert.match(
    fs.readFileSync(new URL('../../lib/pixel-office/engine/characters.ts', import.meta.url), 'utf8'),
    /if \(ch\.interactionTarget\.referenceWorldX !== undefined && ch\.interactionTarget\.referenceWorldY !== undefined\) \{[\s\S]*?ch\.x = ch\.interactionTarget\.referenceWorldX[\s\S]*?ch\.y = ch\.interactionTarget\.referenceWorldY/,
  )
})

test('reference base walkable overlay is applied to the runtime tile map', () => {
  assert.match(officeState, /private applyReferenceWalkableTileMap\(\): void/)
  assert.match(
    officeState,
    /for \(const rect of this\.theme\.referenceWalkableRects\)[\s\S]*?this\.tileMap\[r\]\[c\] = TileType\.FLOOR_4/,
  )
  assert.match(
    officeState,
    /for \(const tile of this\.theme\.referenceWalkableTiles\)[\s\S]*?this\.tileMap\[tile\.row\]\[tile\.col\] = TileType\.FLOOR_4/,
  )
  assert.match(
    officeState,
    /this\.tileMap = layoutToTileMap\(this\.layout\)[\s\S]*?this\.applyReferenceWalkableTileMap\(\)/,
  )
})

test('does not use a desk-surface override for researcher placement', () => {
  assert.doesNotMatch(officeState, /blocked\.delete\('11,8'\)/)
  const blocked = buildReferenceBlockedTiles()
  assert.equal(blocked.has('11,6'), false, 'researcher target must be a reachable floor tile in front of the upper workstation')
  assert.equal(blocked.has('11,9'), false, 'lower main-desk approach remains walkable but must not be the researcher work target')
  assert.doesNotMatch(
    roomRegistry,
    /researcher-upper-workbench-computer'[^}\n]*row:\s*9/,
    'researcher must not route to the lower main desk approach',
  )
})

test('recognizes researcher profile even when activity id or label is decorated', () => {
  assert.match(
    agentVisualProfile,
    /resolveAgentVisualProfileSingle\(activity: AgentVisualProfileActivity\)/,
  )
  assert.match(
    agentVisualProfile,
    /const exactRole = EXACT_ROLE_ALIASES\[canonicalId\]/,
  )
  assert.match(
    officeState,
    /private getAgentProfileKey\(ch: Character\): string \| null/,
  )
  assert.match(
    officeState,
    /label\.includes\('researcher'\)[\s\S]*?'agent-lab-green'/,
  )
  assert.match(
    officeState,
    /label\.includes\('研究'\)[\s\S]*?'agent-lab-green'/,
  )
})

test('blocks the upper research shelf surface for every agent', () => {
  const walkableTiles = constBlock(officeThemes, 'REFERENCE_BASE_WALKABLE_TILES')
  const bodyMarginBlockTiles = constBlock(officeThemes, 'REFERENCE_BASE_BODY_MARGIN_BLOCK_TILES')

  assert.doesNotMatch(
    walkableTiles,
    /\{ col:\s*10,\s*row:\s*6 \}/,
  )
  assert.match(
    bodyMarginBlockTiles,
    /\{ col:\s*10,\s*row:\s*6 \}/,
  )
  assert.doesNotMatch(
    roomRegistry,
    /col:\s*10,\s*row:\s*6/,
  )
})

test('places builder in front of the build workshop bench facing it', () => {
  assert.match(
    agentVisualProfile,
    /builder:\s*\{ profileId:\s*'builder',\s*roleKey:\s*'builder',\s*spriteId:\s*'agent-build-mech',\s*roomKey:\s*'build',\s*roomId:\s*'build'/,
  )
  assert.match(
    agentVisualProfile,
    /build:\s*'builder'/,
  )
  assert.match(
    roomRegistry,
    /roomId:\s*'build',\s*col:\s*18,\s*row:\s*11,\s*facingDir:\s*DIR\.UP,\s*label:\s*'build-workbench-front',\s*visualMode:\s*'seated',\s*referenceWorldX:\s*295\.5,\s*referenceWorldY:\s*147\.5/,
  )
  assert.match(
    officeThemes,
    /'agent-build-mech':\s*\{ roomId:\s*'build',\s*label:\s*'build-workbench-front' \}/,
  )
  assert.match(
    officeState,
    /label\.includes\('builder'\) \|\| label\.includes\('build'\)[\s\S]*?'agent-build-mech'/,
  )
})

test('keeps builder work point and idle route reachable from common idle positions', () => {
  const blocked = buildReferenceBlockedTiles()
  const builderWorkPoint = parseWorkPoints(roomRegistry)
    .find((point) => point.label === 'build-workbench-front')
  assert.ok(builderWorkPoint, 'missing builder work point')
  assert.equal(blocked.has(`${builderWorkPoint.col},${builderWorkPoint.row}`), false)

  for (const start of [
    { col: 14, row: 19 },
    { col: 11, row: 18 },
    { col: 17, row: 18 },
    { col: 9, row: 14 },
  ]) {
    assert.ok(
      hasPath(start, builderWorkPoint, blocked),
      `builder should reach work point from ${start.col},${start.row}`,
    )
  }

  const route = profileIdleRoute('agent-build-mech')
  assert.ok(route.length >= 6)
  for (let i = 0; i < route.length; i++) {
    const from = route[i]
    const to = route[(i + 1) % route.length]
    assert.ok(
      hasPath(from, to, blocked),
      `builder idle route segment should be reachable from ${from.col},${from.row} to ${to.col},${to.row}`,
    )
  }
})

test('places writer at the delivery center workstation computer', () => {
  assert.match(
    agentVisualProfile,
    /writer:\s*\{ profileId:\s*'writer',\s*roleKey:\s*'writer',\s*spriteId:\s*'agent-delivery-blond',\s*roomKey:\s*'delivery',\s*roomId:\s*'delivery'/,
  )
  assert.match(
    agentVisualProfile,
    /write:\s*'writer'/,
  )
  assert.match(
    roomRegistry,
    /roomId:\s*'delivery',\s*col:\s*26,\s*row:\s*17,\s*facingDir:\s*DIR\.UP,\s*label:\s*'delivery-writer-computer',\s*visualMode:\s*'seated',\s*referenceWorldX:\s*387\.5,\s*referenceWorldY:\s*253\.5/,
  )
  assert.match(
    officeThemes,
    /'agent-delivery-blond':\s*\{ roomId:\s*'delivery',\s*label:\s*'delivery-writer-computer' \}/,
  )
})

test('keeps writer work point and idle route reachable from common idle positions', () => {
  const blocked = buildReferenceBlockedTiles()
  const writerWorkPoint = parseWorkPoints(roomRegistry)
    .find((point) => point.label === 'delivery-writer-computer')
  assert.ok(writerWorkPoint, 'missing writer work point')
  assert.equal(blocked.has(`${writerWorkPoint.col},${writerWorkPoint.row}`), false)

  for (const start of [
    { col: 3, row: 11 },
    { col: 4, row: 12 },
    { col: 5, row: 12 },
    { col: 6, row: 12 },
    { col: 7, row: 12 },
    { col: 14, row: 19 },
    { col: 17, row: 18 },
    { col: 20, row: 13 },
    { col: 23, row: 17 },
  ]) {
    assert.ok(
      hasPath(start, writerWorkPoint, blocked),
      `writer should reach work point from ${start.col},${start.row}`,
    )
  }

  const route = profileIdleRoute('agent-delivery-blond')
  assert.ok(route.length >= 6)
  for (let i = 0; i < route.length; i++) {
    const from = route[i]
    const to = route[(i + 1) % route.length]
    assert.ok(
      hasPath(from, to, blocked),
      `writer idle route segment should be reachable from ${from.col},${from.row} to ${to.col},${to.row}`,
    )
  }
})

test('places tester at the data room workstation computer', () => {
  assert.match(
    agentVisualProfile,
    /tester:\s*\{ profileId:\s*'tester',\s*roleKey:\s*'tester',\s*spriteId:\s*'agent-delivery-purple',\s*roomKey:\s*'test',\s*roomId:\s*'test'/,
  )
  assert.match(
    agentVisualProfile,
    /test:\s*'tester'/,
  )
  assert.match(
    roomRegistry,
    /roomId:\s*'test',\s*col:\s*26,\s*row:\s*10,\s*facingDir:\s*DIR\.UP,\s*label:\s*'test-workstation-computer',\s*visualMode:\s*'seated',\s*referenceWorldX:\s*391\.5,\s*referenceWorldY:\s*162\.5/,
  )
  assert.match(
    officeThemes,
    /'agent-delivery-purple':\s*\{ roomId:\s*'test',\s*label:\s*'test-workstation-computer' \}/,
  )
})

test('places hospital writer builder and tester in distinct semantic departments', () => {
  assert.match(
    hospitalMap,
    /writer:\s*\{\s*id:\s*'dock-writer',\s*x:\s*870,\s*y:\s*1042,\s*waypointId:\s*'pharmacy-door-inside'[\s\S]*?label:\s*'Pharmacy Records'/,
  )
  assert.match(
    hospitalMap,
    /builder:\s*\{\s*id:\s*'dock-builder',\s*x:\s*2320,\s*y:\s*562,\s*waypointId:\s*'imaging-door-inside'[\s\S]*?label:\s*'Imaging Department'/,
  )
  assert.match(
    hospitalMap,
    /tester:\s*\{\s*id:\s*'dock-tester',\s*x:\s*2163,\s*y:\s*562,\s*waypointId:\s*'imaging-door-inside'[\s\S]*?label:\s*'Imaging Review'/,
  )
  assert.match(
    hospitalMap,
    /writer:\s*\[[\s\S]*?id:\s*'semantic-writer-pharmacy-records'[\s\S]*?waypointId:\s*'pharmacy-door-inside'/,
  )
  assert.match(
    hospitalMap,
    /builder:\s*\[[\s\S]*?id:\s*'semantic-builder-imaging-console'[\s\S]*?waypointId:\s*'imaging-door-inside'/,
  )
})

test('keeps tester work point and idle route reachable from common idle positions', () => {
  const blocked = buildReferenceBlockedTiles()
  const testerWorkPoint = parseWorkPoints(roomRegistry)
    .find((point) => point.label === 'test-workstation-computer')
  assert.ok(testerWorkPoint, 'missing tester work point')
  assert.equal(blocked.has(`${testerWorkPoint.col},${testerWorkPoint.row}`), false)

  for (const start of [
    { col: 3, row: 11 },
    { col: 4, row: 12 },
    { col: 5, row: 12 },
    { col: 6, row: 12 },
    { col: 7, row: 12 },
    { col: 14, row: 19 },
    { col: 17, row: 18 },
    { col: 21, row: 12 },
    { col: 24, row: 7 },
  ]) {
    assert.ok(
      hasPath(start, testerWorkPoint, blocked),
      `tester should reach work point from ${start.col},${start.row}`,
    )
  }

  const route = profileIdleRoute('agent-delivery-purple')
  assert.ok(route.length >= 6)
  for (let i = 0; i < route.length; i++) {
    const from = route[i]
    const to = route[(i + 1) % route.length]
    assert.ok(
      hasPath(from, to, blocked),
      `tester idle route segment should be reachable from ${from.col},${from.row} to ${to.col},${to.row}`,
    )
  }
})

test('keeps writer and tester working routes out of the meeting room by profile', () => {
  assert.match(
    officeState,
    /const match = this\.theme\.coreAgentWorkPointLabels\[profileId\][\s\S]*?this\.theme\.rooms\[match\.roomId\]\.workPoints\.find\(point => point\.label === match\.label\)/,
  )
  assert.match(
    officeThemes,
    /'agent-delivery-purple':\s*\{ roomId:\s*'test',\s*label:\s*'test-workstation-computer' \}/,
  )
  assert.match(
    officeThemes,
    /'agent-delivery-blond':\s*\{ roomId:\s*'delivery',\s*label:\s*'delivery-writer-computer' \}/,
  )
  assert.doesNotMatch(
    officeState,
    /agent-delivery-blond[\s\S]{0,160}meeting-lower-computer/,
  )
  assert.doesNotMatch(
    officeState,
    /agent-delivery-purple[\s\S]{0,160}meeting-lower-computer/,
  )
})

test('routes waiting tester through setAgentTool instead of leaving it in meeting spawn', () => {
  assert.match(
    agentBridge,
    /case 'waiting':[\s\S]*?office\.setAgentActive\(charId,\s*true\)[\s\S]*?office\.setAgentTool\(charId,\s*activity\.currentTool \|\| 'working'\)[\s\S]*?office\.showWaitingBubble\(charId\)/,
  )
  assert.match(
    officeState,
    /showWaitingBubble\(id: number\): void \{[\s\S]*?if \(!ch\.currentTool\) this\.routeAgentToToolRoom\(ch,\s*'working'\)/,
  )
})

test('recognizes writer and tester profiles from decorated ids and names', () => {
  assert.match(agentVisualProfile, /resolveAgentVisualProfileSingle\(activity: AgentVisualProfileActivity\)/)
  assert.match(
    agentVisualProfile,
    /const canonicalId = getCanonicalAgentId\(activity\.agentId\)/,
  )
  assert.match(
    agentVisualProfile,
    /roleKey:\s*'writer'[\s\S]*write\|writer\|doc/,
  )
  assert.match(
    agentVisualProfile,
    /roleKey:\s*'tester'[\s\S]*test\|tester\|qa/,
  )
  assert.doesNotMatch(
    agentVisualProfile,
    /const profile = AGENT_VISUAL_PROFILES\[agentProfileKey\]/,
  )
  assert.match(
    agentBridge,
    /ch\.agentProfileId = profile\.spriteId/,
    'unknown user-defined OpenClaw agents should still receive a stable adaptive profile',
  )
  assert.match(
    agentVisualProfile,
    /forAgentSet\(activities: AgentVisualProfileActivity\[\]\): AgentVisualProfile\[\][\s\S]*resolveAgentVisualProfilesForSet/,
    'unknown agent naming schemes should be distributed across multiple rooms instead of collapsing to fallback',
  )
})

test('uses distinct idle patrol areas for each core agent profile', () => {
  assert.match(officeState, /private getIdleWalkableTilesForCharacter\(ch: Character\)/)
  assert.match(
    officeState,
    /const profileId = this\.getAgentProfileKey\(ch\)/,
  )
  for (const profileId of [
    'agent-main-blue',
    'agent-lounge-blue',
    'agent-lab-green',
    'agent-build-mech',
    'agent-delivery-blond',
    'agent-delivery-purple',
  ]) {
    assert.match(officeState, new RegExp(`'${profileId}'`))
  }
  assert.match(
    officeState,
    /const tiles = this\.walkableTiles\.filter\(\(tile\) => areas\.some/,
  )
})

test('keeps coordinator idle patrol out of the infrastructure room', () => {
  const coordinatorTiles = expandTilesFromAreas(profileIdleAreaBlock('agent-lounge-blue'))
  assert.ok(coordinatorTiles.size >= 16, 'coordinator idle patrol should be long enough to read as a route')
  for (const key of coordinatorTiles) {
    const [col, row] = key.split(',').map(Number)
    assert.equal(
      col <= 8 && row >= 13,
      false,
      `coordinator idle patrol should not enter infrastructure room at ${key}`,
    )
  }
})

test('gives every core agent a longer loop-shaped idle route', () => {
  for (const profileId of [
    'agent-main-blue',
    'agent-lounge-blue',
    'agent-lab-green',
    'agent-build-mech',
    'agent-delivery-blond',
    'agent-delivery-purple',
  ]) {
    const tiles = expandTilesFromAreas(profileIdleAreaBlock(profileId))
    assert.ok(tiles.size >= 16, `${profileId} idle patrol should be longer than a small local shuffle`)
    const hasHorizontalLeg = [...tiles].some((key) => {
      const [col, row] = key.split(',').map(Number)
      return tiles.has(`${col + 1},${row}`) && tiles.has(`${col + 2},${row}`)
    })
    const hasVerticalLeg = [...tiles].some((key) => {
      const [col, row] = key.split(',').map(Number)
      return tiles.has(`${col},${row + 1}`) && tiles.has(`${col},${row + 2}`)
    })
    assert.ok(hasHorizontalLeg, `${profileId} idle patrol should include a horizontal route leg`)
    assert.ok(hasVerticalLeg, `${profileId} idle patrol should include a vertical route leg`)
  }
})

test('idle agents use profile patrol tiles and task updates route them back to work', () => {
  assert.match(
    officeState,
    /this\.updateIdleCoreAgent\(ch,\s*dt\)/,
  )
  assert.match(
    officeState,
    /setAgentTool\(id: number, tool: string \| null\): void \{[\s\S]*?ch\.currentTool = tool[\s\S]*?this\.routeAgentToToolRoom\(ch,\s*tool\)/,
  )
  assert.match(
    agentBridge,
    /case 'working':[\s\S]*?office\.setAgentActive\(charId,\s*true\)[\s\S]*?office\.setAgentTool\(charId,\s*activity\.currentTool \|\| 'working'\)/,
  )
})

test('repeated unchanged tool sync does not reset an in-progress work route', () => {
  assert.match(
    officeState,
    /setAgentTool\(id: number, tool: string \| null\): void \{[\s\S]*?if \(ch\.currentTool === tool[\s\S]*?return/,
    'setAgentTool should ignore unchanged tools so polling does not restart movement',
  )
  assert.doesNotMatch(
    officeState,
    /setAgentTool\(id: number, tool: string \| null\): void \{\s*const ch = this\.characters\.get\(id\)\s*if \(ch\) \{\s*ch\.currentTool = tool\s*this\.routeAgentToToolRoom\(ch, tool\)/,
    'setAgentTool must not route unconditionally on every polling sync',
  )
})

test('core idle agents follow dedicated patrol routes without global interaction targets', () => {
  assert.match(
    officeState,
    /private updateIdleCoreAgent\(ch: Character, dt: number\): void/,
  )
  assert.match(
    officeState,
    /const patrolRoute = this\.getIdlePatrolRouteForCharacter\(ch\)/,
  )
  assert.match(
    officeState,
    /this\.forceWalkTo\(ch,\s*target\.col,\s*target\.row\)/,
  )
  assert.match(
    officeState,
    /updateCharacter\(ch,\s*dt,\s*this\.getIdleWalkableTilesForCharacter\(ch\),\s*this\.seats,\s*this\.tileMap,\s*this\.blockedTiles,\s*\[\]\)/,
  )
  assert.match(
    officeState,
    /updateCharacter\(ch,\s*dt,\s*patrolRoute,\s*this\.seats,\s*this\.tileMap,\s*this\.blockedTiles,\s*\[\]\)/,
  )
  for (const profileId of [
    'agent-main-blue',
    'agent-lounge-blue',
    'agent-lab-green',
    'agent-build-mech',
    'agent-delivery-blond',
    'agent-delivery-purple',
  ]) {
    assert.match(officeState, new RegExp(`'${profileId}': \\[`))
  }
})

test('keeps room workpoints and meeting spawn points on walkable reference tiles', () => {
  const blocked = buildReferenceBlockedTiles()
  for (const point of parseWorkPoints(roomRegistry)) {
    assert.equal(
      blocked.has(`${point.col},${point.row}`),
      false,
      `${point.label} should be walkable at ${point.col},${point.row}`,
    )
  }

  for (const spawn of parseTiles(constBlock(officeThemes, 'MEETING_SPAWN_POINTS'))) {
    assert.equal(
      blocked.has(`${spawn.col},${spawn.row}`),
      false,
      `meeting spawn should be walkable at ${spawn.col},${spawn.row}`,
    )
  }
})

test('keeps room workpoint coordinates unique', () => {
  const occupied = new Map()
  for (const point of parseWorkPoints(roomRegistry)) {
    const key = `${point.col},${point.row}`
    assert.equal(
      occupied.has(key),
      false,
      `${point.label} overlaps ${occupied.get(key)} at ${key}`,
    )
    occupied.set(key, point.label)
  }
})

test('does not mark every room work point as walkable', () => {
  assert.doesNotMatch(
    officeState,
    /for \(const room of Object\.values\(ROOM_DEFINITIONS\)\)[\s\S]*?for \(const point of room\.workPoints\)[\s\S]*?blocked\.delete\(`\$\{point\.col\},\$\{point\.row\}`\)/,
  )
})

test('keeps on-call SRE on the lower infrastructure workstation', () => {
  assert.match(officeThemes, /gatewaySre:\s*\{[\s\S]*?standby:\s*\{ col:\s*8,\s*row:\s*18 \}/)
  assert.match(officeState, /this\.theme\.gatewaySre\.standby\.col/)
  assert.match(officeState, /this\.theme\.gatewaySre\.standby\.row/)
  assert.match(
    roomRegistry,
    /roomId:\s*'infra',\s*col:\s*8,\s*row:\s*18,\s*facingDir:\s*DIR\.UP,\s*label:\s*'infra-sre-workstation'/,
  )
})

test('reference-image side walking uses intact side-facing frames without renderer bob', () => {
  assert.match(
    renderer,
    /const useSideStepFrame = isWalking && isReferenceImageAgent && sideWalkFrames\.length > 0/,
  )
  assert.match(
    renderer,
    /sideWalkFrames\[sideActionFrame % sideWalkFrames\.length\]/,
  )
  assert.match(
    renderer,
    /displayDir === Direction\.LEFT \|\| displayDir === Direction\.RIGHT[\s\S]*?useSideStepFrame \? sideWalkFrames\[sideActionFrame % sideWalkFrames\.length\]/,
  )
  assert.match(
    renderer,
    /getPatternFrame\(walkAnimationPhase, \[0, 1, 2\], sideWalkFrames\.length\)/,
  )
  assert.doesNotMatch(renderer, /sideWalkUsesVerticalMotion/)
  assert.match(renderer, /const footLift = isReferenceImageAgent \? 0 : Math\.max\(0, stepPhase\) \* 1\.8/)
  assert.doesNotMatch(renderer, /sourceLegY/, 'side-facing reference sprites should not be split into upper and lower body segments')
  assert.doesNotMatch(renderer, /drawPart\(/, 'side-facing reference sprites should remain a single intact sprite draw')
})

test('hospital fallback agents declare the generated side-facing baseline', () => {
  assert.match(
    officeThemes,
    /referenceAgentSideFacing:\s*\{[\s\S]*?'hospital-assistant':\s*'right'/,
    'unknown user agents render as hospital-assistant, so horizontal movement must flip from its actual baseline',
  )
})

test('reference agent loader loads the complete side walking frame sequence', () => {
  const page = fs.readFileSync(new URL('../../app/pixel-office/page.tsx', import.meta.url), 'utf8')
  assert.match(
    page,
    /walk-\$\{view\}-\$\{frame\}\.png[\s\S]*tryLoadFrame\(frame \+ 1\)/,
  )
  assert.match(page, /loadWalkFrames\('side'/)
  assert.doesNotMatch(
    page,
    /sideStepSprite/,
  )
})
