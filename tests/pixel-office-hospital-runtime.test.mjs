import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const root = process.cwd()
const hospitalMapFile = path.join(root, 'lib/pixel-office/map/hospitalOfficeV2Map.ts')
const hospitalMaskFile = path.join(root, 'lib/pixel-office/map/hospitalOfficeV2Mask.json')
const officeStateFile = path.join(root, 'lib/pixel-office/engine/officeState.ts')

const SEGMENT_WALKABLE_SAMPLE_STEP_PX = 12
const AGENT_FOOTPRINT_SAMPLE_STEP_PX = 10
const AGENT_FOOTPRINT_X_SCALE = 0.22
const AGENT_FOOTPRINT_Y_SCALE = 0.12
const AGENT_FOOTPRINT_MAX_X_PX = 18
const AGENT_FOOTPRINT_MAX_Y_PX = 10
const AGENT_SAFE_POINT_SEARCH_RADIUS_PX = 320
const AGENT_SAFE_POINT_SEARCH_STEP_PX = 4
const HOSPITAL_WORKFLOW_COURIER_SAFE_RADIUS_PX = 0
const FOOTPRINT_GRID_PATH_STEP_PX = 16

function pointInPolygon(point, polygon) {
  let inside = false
  const points = polygon.points
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const a = points[i]
    const b = points[j]
    const intersects = ((a.y > point.y) !== (b.y > point.y)) &&
      point.x < ((b.x - a.x) * (point.y - a.y)) / ((b.y - a.y) || 1) + a.x
    if (intersects) inside = !inside
  }
  return inside
}

function isPointWalkable(map, point) {
  const inWalkable = map.walkablePolygons.length === 0 ||
    map.walkablePolygons.some((polygon) => pointInPolygon(point, polygon))
  if (!inWalkable) return false
  return !map.collisionPolygons.some((polygon) => pointInPolygon(point, polygon))
}

function getAgentFootprintRadii(map) {
  const radius = Math.max(0, map.agentSafeRadiusPx)
  return getFootprintRadiiForSafeRadius(radius)
}

function getFootprintRadiiForSafeRadius(radius) {
  if (radius <= 0) return { x: 0, y: 0 }
  return {
    x: Math.min(AGENT_FOOTPRINT_MAX_X_PX, Math.max(6, radius * AGENT_FOOTPRINT_X_SCALE)),
    y: Math.min(AGENT_FOOTPRINT_MAX_Y_PX, Math.max(4, radius * AGENT_FOOTPRINT_Y_SCALE)),
  }
}

function footprintSamplesForRadii(point, radii) {
  return [
    point,
    { x: point.x - radii.x, y: point.y },
    { x: point.x + radii.x, y: point.y },
    { x: point.x, y: point.y - radii.y },
    { x: point.x, y: point.y + radii.y },
    { x: point.x - radii.x * 0.72, y: point.y - radii.y * 0.72 },
    { x: point.x + radii.x * 0.72, y: point.y - radii.y * 0.72 },
    { x: point.x - radii.x * 0.72, y: point.y + radii.y * 0.72 },
    { x: point.x + radii.x * 0.72, y: point.y + radii.y * 0.72 },
  ]
}

function agentFootprintSamples(map, point) {
  return footprintSamplesForRadii(point, getAgentFootprintRadii(map))
}

function isAgentPointWalkable(map, point) {
  return agentFootprintSamples(map, point).every((sample) => isPointWalkable(map, sample))
}

function isFootprintPointWalkable(map, point, safeRadiusPx) {
  return footprintSamplesForRadii(point, getFootprintRadiiForSafeRadius(Math.max(0, safeRadiusPx)))
    .every((sample) => isPointWalkable(map, sample))
}

function findNearestAgentWalkablePoint(map, point, maxRadius = AGENT_SAFE_POINT_SEARCH_RADIUS_PX) {
  if (isAgentPointWalkable(map, point)) return point
  for (let radius = AGENT_SAFE_POINT_SEARCH_STEP_PX; radius <= maxRadius; radius += AGENT_SAFE_POINT_SEARCH_STEP_PX) {
    const circumference = Math.max(12, Math.ceil((Math.PI * 2 * radius) / AGENT_SAFE_POINT_SEARCH_STEP_PX))
    for (let index = 0; index < circumference; index += 1) {
      const angle = (Math.PI * 2 * index) / circumference
      const candidate = {
        x: Math.round(point.x + Math.cos(angle) * radius),
        y: Math.round(point.y + Math.sin(angle) * radius),
      }
      if (isAgentPointWalkable(map, candidate)) return candidate
    }
  }
  return null
}

function findNearestFootprintWalkablePoint(map, point, safeRadiusPx, maxRadius = AGENT_SAFE_POINT_SEARCH_RADIUS_PX) {
  if (isFootprintPointWalkable(map, point, safeRadiusPx)) return point
  for (let radius = AGENT_SAFE_POINT_SEARCH_STEP_PX; radius <= maxRadius; radius += AGENT_SAFE_POINT_SEARCH_STEP_PX) {
    const circumference = Math.max(12, Math.ceil((Math.PI * 2 * radius) / AGENT_SAFE_POINT_SEARCH_STEP_PX))
    for (let index = 0; index < circumference; index += 1) {
      const angle = (Math.PI * 2 * index) / circumference
      const candidate = {
        x: Math.round(point.x + Math.cos(angle) * radius),
        y: Math.round(point.y + Math.sin(angle) * radius),
      }
      if (isFootprintPointWalkable(map, candidate, safeRadiusPx)) return candidate
    }
  }
  return null
}

function findLocalAgentPatrolTarget(map, from, seed = 0) {
  const start = findNearestAgentWalkablePoint(map, from)
  if (!start) return null
  const distances = [220, 180, 140, 100, 72, 48, 32, 24, 16]
  const angleOffset = ((seed % 16) / 16) * Math.PI * 2
  for (const radius of distances) {
    for (let index = 0; index < 16; index += 1) {
      const angle = angleOffset + (Math.PI * 2 * index) / 16
      const candidate = {
        x: Math.round(start.x + Math.cos(angle) * radius),
        y: Math.round(start.y + Math.sin(angle) * radius),
      }
      if (!isAgentPointWalkable(map, candidate)) continue
      if (canAgentTravelDirectly(map, start, candidate)) return candidate
    }
  }
  return null
}

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

function orientation(a, b, c) {
  return (b.y - a.y) * (c.x - b.x) - (b.x - a.x) * (c.y - b.y)
}

function onSegment(a, b, c) {
  return b.x <= Math.max(a.x, c.x) && b.x >= Math.min(a.x, c.x) &&
    b.y <= Math.max(a.y, c.y) && b.y >= Math.min(a.y, c.y)
}

function segmentsIntersect(a, b, c, d) {
  const o1 = orientation(a, b, c)
  const o2 = orientation(a, b, d)
  const o3 = orientation(c, d, a)
  const o4 = orientation(c, d, b)
  if ((o1 > 0) !== (o2 > 0) && (o3 > 0) !== (o4 > 0)) return true
  if (o1 === 0 && onSegment(a, c, b)) return true
  if (o2 === 0 && onSegment(a, d, b)) return true
  if (o3 === 0 && onSegment(c, a, d)) return true
  if (o4 === 0 && onSegment(c, b, d)) return true
  return false
}

function segmentIntersectsPolygon(a, b, polygon) {
  if (pointInPolygon(a, polygon) || pointInPolygon(b, polygon)) return true
  const points = polygon.points
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    if (segmentsIntersect(a, b, points[j], points[i])) return true
  }
  return false
}

function segmentStaysInsideWalkable(map, a, b) {
  if (map.walkablePolygons.length === 0) return true
  const segmentLength = Math.max(1, distance(a, b))
  const sampleCount = Math.max(1, Math.ceil(segmentLength / SEGMENT_WALKABLE_SAMPLE_STEP_PX))
  for (let index = 0; index <= sampleCount; index += 1) {
    const t = index / sampleCount
    const point = {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
    }
    if (!isPointWalkable(map, point)) return false
  }
  return true
}

function segmentStaysInsideAgentWalkable(map, a, b) {
  if (map.walkablePolygons.length === 0) return true
  const segmentLength = Math.max(1, distance(a, b))
  const sampleCount = Math.max(1, Math.ceil(segmentLength / AGENT_FOOTPRINT_SAMPLE_STEP_PX))
  for (let index = 0; index <= sampleCount; index += 1) {
    const t = index / sampleCount
    const point = {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
    }
    if (!isAgentPointWalkable(map, point)) return false
  }
  return true
}

function canTravelDirectly(map, a, b) {
  if (!isPointWalkable(map, a) || !isPointWalkable(map, b)) return false
  if (!segmentStaysInsideWalkable(map, a, b)) return false
  return !map.collisionPolygons.some((polygon) => segmentIntersectsPolygon(a, b, polygon))
}

function canAgentTravelDirectly(map, a, b) {
  if (!isAgentPointWalkable(map, a) || !isAgentPointWalkable(map, b)) return false
  if (!segmentStaysInsideAgentWalkable(map, a, b)) return false
  return !map.collisionPolygons.some((polygon) => segmentIntersectsPolygon(a, b, polygon))
}

function canFootprintTravelDirectly(map, a, b, safeRadiusPx) {
  if (!isFootprintPointWalkable(map, a, safeRadiusPx) || !isFootprintPointWalkable(map, b, safeRadiusPx)) return false
  const segmentLength = Math.max(1, distance(a, b))
  const sampleCount = Math.max(1, Math.ceil(segmentLength / AGENT_FOOTPRINT_SAMPLE_STEP_PX))
  for (let index = 0; index <= sampleCount; index += 1) {
    const t = index / sampleCount
    const point = {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
    }
    if (!isFootprintPointWalkable(map, point, safeRadiusPx)) return false
  }
  return true
}

function isPathWalkable(map, points) {
  if (points.length === 0) return true
  if (!points.every((point) => isPointWalkable(map, point))) return false
  for (let index = 1; index < points.length; index += 1) {
    if (!canTravelDirectly(map, points[index - 1], points[index])) return false
  }
  return true
}

function isAgentPathWalkable(map, points) {
  if (points.length === 0) return true
  if (!points.every((point) => isAgentPointWalkable(map, point))) return false
  for (let index = 1; index < points.length; index += 1) {
    if (!canAgentTravelDirectly(map, points[index - 1], points[index])) return false
  }
  return true
}

function isFootprintPathWalkable(map, points, safeRadiusPx) {
  if (points.length === 0) return true
  if (!points.every((point) => isFootprintPointWalkable(map, point, safeRadiusPx))) return false
  for (let index = 1; index < points.length; index += 1) {
    if (!canFootprintTravelDirectly(map, points[index - 1], points[index], safeRadiusPx)) return false
  }
  return true
}

function polygonIntersectsRect(polygon, rect) {
  const rectCorners = [
    { x: rect.minX, y: rect.minY },
    { x: rect.maxX, y: rect.minY },
    { x: rect.maxX, y: rect.maxY },
    { x: rect.minX, y: rect.maxY },
  ]
  if (polygon.points.some((point) => point.x >= rect.minX && point.x <= rect.maxX && point.y >= rect.minY && point.y <= rect.maxY)) return true
  if (rectCorners.some((point) => pointInPolygon(point, polygon))) return true
  const rectEdges = rectCorners.map((point, index) => [point, rectCorners[(index + 1) % rectCorners.length]])
  for (let index = 0; index < polygon.points.length; index += 1) {
    const a = polygon.points[index]
    const b = polygon.points[(index + 1) % polygon.points.length]
    if (rectEdges.some(([rectA, rectB]) => segmentsIntersect(a, b, rectA, rectB))) return true
  }
  return false
}

function getOccludersForCharacterBounds(map, footPoint, bounds) {
  return map.occluders
    .filter((occluder) => footPoint.y < Math.max(...occluder.points.map((point) => point.y)) && polygonIntersectsRect(occluder, bounds))
    .sort((a, b) => a.zY - b.zY)
}

function smoothPath(map, points) {
  if (points.length <= 2) return points
  const result = [points[0]]
  let anchorIndex = 0
  while (anchorIndex < points.length - 1) {
    let nextIndex = points.length - 1
    while (nextIndex > anchorIndex + 1 && !canAgentTravelDirectly(map, points[anchorIndex], points[nextIndex])) {
      nextIndex -= 1
    }
    result.push(points[nextIndex])
    anchorIndex = nextIndex
  }
  return result
}

function findRegionPath(map, from, to) {
  const start = findNearestAgentWalkablePoint(map, from)
  const target = findNearestAgentWalkablePoint(map, to)
  if (!start || !target) return []
  if (canAgentTravelDirectly(map, start, target)) return start === from ? [target] : [start, target]
  const candidates = [
    { id: '__start', x: start.x, y: start.y },
    { id: '__target', x: target.x, y: target.y },
    ...map.waypoints.filter((point) => isAgentPointWalkable(map, point)),
  ]
  const nodeById = new Map(candidates.map((point) => [point.id, point]))
  const links = new Map(candidates.map((point) => [point.id, []]))
  for (let i = 0; i < candidates.length; i += 1) {
    for (let j = i + 1; j < candidates.length; j += 1) {
      if (!canAgentTravelDirectly(map, candidates[i], candidates[j])) continue
      links.get(candidates[i].id).push(candidates[j].id)
      links.get(candidates[j].id).push(candidates[i].id)
    }
  }

  const open = new Set(['__start'])
  const cameFrom = new Map()
  const gScore = new Map([['__start', 0]])
  const fScore = new Map([['__start', distance(start, target)]])

  while (open.size > 0) {
    let current = [...open][0]
    for (const candidate of open) {
      if ((fScore.get(candidate) ?? Number.POSITIVE_INFINITY) < (fScore.get(current) ?? Number.POSITIVE_INFINITY)) {
        current = candidate
      }
    }
    if (current === '__target') {
      const ids = [current]
      while (cameFrom.has(ids[0])) ids.unshift(cameFrom.get(ids[0]))
      return smoothPath(map, ids.slice(1).map((id) => nodeById.get(id)))
    }
    open.delete(current)
    for (const next of links.get(current) ?? []) {
      const tentative = (gScore.get(current) ?? Number.POSITIVE_INFINITY) +
        distance(nodeById.get(current), nodeById.get(next))
      if (tentative >= (gScore.get(next) ?? Number.POSITIVE_INFINITY)) continue
      cameFrom.set(next, current)
      gScore.set(next, tentative)
      fScore.set(next, tentative + distance(nodeById.get(next), target))
      open.add(next)
    }
  }
  return []
}

function smoothFootprintPath(map, points, safeRadiusPx) {
  if (points.length <= 2) return points
  const result = [points[0]]
  let anchorIndex = 0
  while (anchorIndex < points.length - 1) {
    let nextIndex = points.length - 1
    while (nextIndex > anchorIndex + 1 && !canFootprintTravelDirectly(map, points[anchorIndex], points[nextIndex], safeRadiusPx)) {
      nextIndex -= 1
    }
    result.push(points[nextIndex])
    anchorIndex = nextIndex
  }
  return result
}

function findFootprintRegionPath(map, from, to, safeRadiusPx) {
  const start = findNearestFootprintWalkablePoint(map, from, safeRadiusPx)
  const target = findNearestFootprintWalkablePoint(map, to, safeRadiusPx)
  if (!start || !target) return []
  if (canFootprintTravelDirectly(map, start, target, safeRadiusPx)) return start === from ? [target] : [start, target]
  const step = FOOTPRINT_GRID_PATH_STEP_PX
  const minCol = 0
  const maxCol = Math.ceil(map.imageSize.width / step)
  const minRow = 0
  const maxRow = Math.ceil(map.imageSize.height / step)
  const keyFor = (col, row) => `${col},${row}`
  const pointFor = (col, row) => ({
    x: Math.max(0, Math.min(map.imageSize.width, col * step)),
    y: Math.max(0, Math.min(map.imageSize.height, row * step)),
  })
  const nearestCell = (point) => ({
    col: Math.max(minCol, Math.min(maxCol, Math.round(point.x / step))),
    row: Math.max(minRow, Math.min(maxRow, Math.round(point.y / step))),
  })
  const startCell = nearestCell(start)
  const targetCell = nearestCell(target)
  const startKey = keyFor(startCell.col, startCell.row)
  const targetKey = keyFor(targetCell.col, targetCell.row)
  const startWalkableKey = isFootprintPointWalkable(map, pointFor(startCell.col, startCell.row), safeRadiusPx)
    ? startKey
    : keyFor(Math.round(start.x / step), Math.round(start.y / step))
  const open = new Set([startWalkableKey])
  const queue = [startWalkableKey]
  const cameFrom = new Map()
  const pointCache = new Map([[startWalkableKey, start], [targetKey, target]])
  const cellPoint = (key) => {
    const cached = pointCache.get(key)
    if (cached) return cached
    const [col, row] = key.split(',').map(Number)
    const point = pointFor(col, row)
    pointCache.set(key, point)
    return point
  }
  const isCellWalkable = (key) => isFootprintPointWalkable(map, cellPoint(key), safeRadiusPx)
  while (open.size > 0) {
    const current = queue.shift()
    if (!current) break
    open.delete(current)
    if (current === targetKey || canFootprintTravelDirectly(map, cellPoint(current), target, safeRadiusPx)) {
      const keys = [current]
      while (cameFrom.has(keys[0])) keys.unshift(cameFrom.get(keys[0]))
      const points = keys.slice(1).map((key) => cellPoint(key))
      points.push(target)
      return points
    }
    const [col, row] = current.split(',').map(Number)
    for (let dCol = -1; dCol <= 1; dCol += 1) {
      for (let dRow = -1; dRow <= 1; dRow += 1) {
        if (dCol === 0 && dRow === 0) continue
        const nextCol = col + dCol
        const nextRow = row + dRow
        if (nextCol < minCol || nextRow < minRow || nextCol > maxCol || nextRow > maxRow) continue
        const nextKey = keyFor(nextCol, nextRow)
        if (cameFrom.has(nextKey) || nextKey === startWalkableKey || open.has(nextKey)) continue
        if (!isCellWalkable(nextKey)) continue
        if (!canFootprintTravelDirectly(map, cellPoint(current), cellPoint(nextKey), safeRadiusPx)) continue
        cameFrom.set(nextKey, current)
        open.add(nextKey)
        queue.push(nextKey)
      }
    }
  }
  return []
}

function findWaypointPath(map, startId, targetId) {
  const nodes = new Map(map.waypoints.map((point) => [point.id, point]))
  const links = new Map(map.waypoints.map((point) => [point.id, []]))
  for (const edge of map.edges) {
    if (!links.has(edge.from) || !links.has(edge.to)) continue
    links.get(edge.from).push(edge.to)
    links.get(edge.to).push(edge.from)
  }
  const open = new Set([startId])
  const cameFrom = new Map()
  const gScore = new Map([[startId, 0]])
  const fScore = new Map([[startId, distance(nodes.get(startId), nodes.get(targetId))]])
  while (open.size > 0) {
    let current = [...open][0]
    for (const candidate of open) {
      if ((fScore.get(candidate) ?? Number.POSITIVE_INFINITY) < (fScore.get(current) ?? Number.POSITIVE_INFINITY)) current = candidate
    }
    if (current === targetId) {
      const ids = [current]
      while (cameFrom.has(ids[0])) ids.unshift(cameFrom.get(ids[0]))
      return ids.map((id) => nodes.get(id))
    }
    open.delete(current)
    for (const next of links.get(current) ?? []) {
      const tentative = (gScore.get(current) ?? Number.POSITIVE_INFINITY) + distance(nodes.get(current), nodes.get(next))
      if (tentative >= (gScore.get(next) ?? Number.POSITIVE_INFINITY)) continue
      cameFrom.set(next, current)
      gScore.set(next, tentative)
      fScore.set(next, tentative + distance(nodes.get(next), nodes.get(targetId)))
      open.add(next)
    }
  }
  return []
}

function findWorkflowWaypointPath(map, roomWaypointId, from, to) {
  return findFootprintRegionPath(map, from, to, HOSPITAL_WORKFLOW_COURIER_SAFE_RADIUS_PX)
}

function parsePointObject(text) {
  const fields = {}
  for (const key of ['id', 'waypointId', 'label']) {
    const match = text.match(new RegExp(`${key}: '([^']+)'`))
    if (match) fields[key] = match[1]
  }
  for (const key of ['x', 'y']) {
    const match = text.match(new RegExp(`${key}: (\\d+)`))
    if (match) fields[key] = Number(match[1])
  }
  const facing = text.match(/facingDir: Direction\.([A-Z]+)/)
  if (facing) fields.facingDir = facing[1].toLowerCase()
  return fields
}

function parseHospitalMap(source, mask) {
  const waypointMatches = [...source.matchAll(/\{\s*id: '([^']+)', x: (\d+), y: (\d+), label: '([^']+)'\s*\}/g)]
  const waypoints = waypointMatches.map((match) => ({
    id: match[1],
    x: Number(match[2]),
    y: Number(match[3]),
    label: match[4],
  }))
  const edgeBlock = source.match(/edges: \[([\s\S]*?)\n  \],\n  roleDocks:/)?.[1] ?? ''
  const edges = [...edgeBlock.matchAll(/\{\s*from:\s*'([^']+)',\s*to:\s*'([^']+)'\s*\}/g)]
    .map((match) => ({ from: match[1], to: match[2] }))
  const roleDocks = {}
  const roleBlock = source.match(/roleDocks: \{([\s\S]*?)\n  \},\n  semanticDocks:/)?.[1] ?? ''
  for (const match of roleBlock.matchAll(/(\w+): \{([^}]+)\}/g)) {
    roleDocks[match[1]] = parsePointObject(match[2])
  }
  const semanticDocks = {}
  const semanticBlock = source.match(/semanticDocks: \{([\s\S]*?)\n  \},\n  customDocks:/)?.[1] ?? ''
  for (const role of ['main', 'coordinator', 'researcher', 'builder', 'tester', 'writer', 'gateway_sre', 'frontdesk', 'fallback']) {
    const roleRegex = new RegExp(`${role}: \\[([\\s\\S]*?)\\n    \\]`)
    const block = semanticBlock.match(roleRegex)?.[1] ?? ''
    semanticDocks[role] = [...block.matchAll(/\{([^}]+)\}/g)].map((match) => parsePointObject(match[1]))
  }
  return {
    imageSize: { width: 3840, height: 2160 },
    agentSafeRadiusPx: 55,
    walkablePolygons: mask.walkablePolygons,
    collisionPolygons: mask.collisionPolygons,
    waypoints,
    edges,
    roleDocks,
    semanticDocks,
    occluders: mask.occluders,
  }
}

const source = fs.readFileSync(hospitalMapFile, 'utf8')
const officeStateSource = fs.readFileSync(officeStateFile, 'utf8')
const mask = JSON.parse(fs.readFileSync(hospitalMaskFile, 'utf8'))
const map = parseHospitalMap(source, mask)

for (const waypoint of map.waypoints) {
  assert.ok(findNearestAgentWalkablePoint(map, waypoint), `waypoint ${waypoint.id} must resolve to a safe footprint point inside the exact walkable mask`)
}

for (const [role, docks] of Object.entries(map.semanticDocks)) {
  assert.ok(docks.length >= 1, `${role} should have at least one user-exported semantic activity point`)
  for (const dock of docks) {
    assert.ok(findNearestAgentWalkablePoint(map, dock), `${dock.id} must resolve to a safe footprint point inside the exact walkable mask`)
    assert.ok(isAgentPointWalkable(map, dock), `${dock.id} should already be an exact safe footprint point and not rely on runtime snapping`)
  }
}

for (const role of ['main', 'coordinator', 'researcher', 'builder', 'tester', 'writer', 'gateway_sre', 'frontdesk', 'fallback']) {
  const dock = map.roleDocks[role]
  assert.ok(isAgentPointWalkable(map, dock), `${role} role dock should already be an exact safe footprint point and not rely on runtime snapping`)
}

for (const [leftRole, rightRole] of [['builder', 'tester'], ['builder', 'researcher'], ['tester', 'researcher']]) {
  const leftDock = map.roleDocks[leftRole]
  const rightDock = map.roleDocks[rightRole]
  const distance = Math.hypot(leftDock.x - rightDock.x, leftDock.y - rightDock.y)
  assert.ok(distance >= 120, `${leftRole} and ${rightRole} primary docks should not overlap visually in the hospital scene`)
}

for (const role of ['main', 'coordinator', 'researcher', 'builder', 'tester', 'writer']) {
  const docks = map.semanticDocks[role]
  for (let index = 1; index < docks.length; index += 1) {
    const path = findRegionPath(map, docks[index - 1], docks[index])
    if (path.length > 0) {
      assert.ok(isAgentPathWalkable(map, path), `${role} path ${docks[index - 1].id} -> ${docks[index].id} must keep the full footprint inside walkable pixels and avoid blocked contours`)
    } else {
      const localTarget = findLocalAgentPatrolTarget(map, docks[index - 1], index)
      assert.ok(localTarget, `${role} should fall back to a local safe patrol target when semantic docks are separated by calibrated obstacles`)
      const localPath = findRegionPath(map, docks[index - 1], localTarget)
      assert.ok(localPath.length > 0, `${role} local fallback patrol should be routable`)
      assert.ok(isAgentPathWalkable(map, localPath), `${role} local fallback patrol must keep the footprint out of blocked masks`)
    }
  }
}

for (const role of ['main', 'coordinator', 'researcher', 'builder', 'tester', 'writer']) {
  const dock = map.roleDocks[role]
  const semanticDock = map.semanticDocks[role][0]
  const path = findRegionPath(map, dock, semanticDock)
  assert.ok(path.length > 0, `${role} should be able to leave its primary dock for semantic patrol`)
  assert.ok(isAgentPathWalkable(map, path), `${role} primary-to-semantic patrol path must not cross walls, desks, or equipment masks`)
}

for (const role of ['main', 'coordinator', 'writer']) {
  const dock = map.semanticDocks[role][0]
  const waypoint = map.waypoints.find((point) => point.id === dock.waypointId)
  assert.ok(waypoint, `${dock.id} should link to a waypoint for observable safe patrol movement`)
  const path = findRegionPath(map, dock, waypoint)
  if (path.length > 0) {
    assert.ok(isAgentPathWalkable(map, path), `${role} semantic-to-waypoint patrol should keep the footprint out of blocked masks`)
  } else {
    const localTarget = findLocalAgentPatrolTarget(map, dock, role.length)
    assert.ok(localTarget, `${role} should use local safe patrol when its linked waypoint is separated by calibrated obstacles`)
    const localPath = findRegionPath(map, dock, localTarget)
    assert.ok(localPath.length > 0, `${role} local semantic patrol should be routable`)
    assert.ok(isAgentPathWalkable(map, localPath), `${role} local semantic patrol should keep the footprint out of blocked masks`)
  }
}

for (const role of ['main', 'coordinator', 'researcher', 'builder', 'tester', 'writer']) {
  for (const dock of map.semanticDocks[role]) {
    const localTarget = findLocalAgentPatrolTarget(map, dock, role.length)
    assert.ok(localTarget, `${dock.id} should have a safe local patrol target so idle movement remains observable without crossing blocked masks`)
    const localPath = findRegionPath(map, dock, localTarget)
    assert.ok(localPath.length > 0, `${dock.id} local patrol path should be routable`)
    assert.ok(isAgentPathWalkable(map, localPath), `${dock.id} local patrol path must keep the footprint out of blocked masks`)
  }
}

const workflowTargetMatch = officeStateSource.match(/handoff:\s*\{\s*x:\s*(\d+),\s*y:\s*(\d+),\s*nodeId:\s*'hospital-workflow-main-handoff'/)
assert.ok(workflowTargetMatch, 'hospital workflow should declare a main handoff point')
const workflowMainHandoff = { x: Number(workflowTargetMatch[1]), y: Number(workflowTargetMatch[2]), id: 'hospital-workflow-main-handoff' }
assert.ok(workflowMainHandoff.x >= 580 && workflowMainHandoff.x <= 720 && workflowMainHandoff.y >= 730 && workflowMainHandoff.y <= 820, 'hospital workflow main handoff point should stay inside General Consultation after the visible doorway')

const workflowBlock = officeStateSource.match(/const HOSPITAL_WORKFLOW_ROOMS:[\s\S]*?= \[([\s\S]*?)\n\]/)?.[1] ?? ''
const workflowRoomBlocks = [...workflowBlock.matchAll(/\{\s*key:\s*'([^']+)'([\s\S]*?)demoPayloads:/g)]
assert.ok(workflowRoomBlocks.length >= 3, 'hospital workflow should keep multiple helper source rooms')
for (const [, roomKey, roomBody] of workflowRoomBlocks) {
  const homeMatch = roomBody.match(/home:\s*\{\s*x:\s*(\d+),\s*y:\s*(\d+),\s*nodeId:\s*'([^']+)'/)
  const waypointMatch = roomBody.match(/waypointId:\s*'([^']+)'/)
  assert.ok(homeMatch, `${roomKey} workflow room should declare a home point`)
  assert.ok(waypointMatch, `${roomKey} workflow room should declare a source waypoint`)
  const home = { x: Number(homeMatch[1]), y: Number(homeMatch[2]), id: homeMatch[3] }
  assert.ok(isFootprintPointWalkable(map, home, HOSPITAL_WORKFLOW_COURIER_SAFE_RADIUS_PX), `${roomKey} workflow home must be safe for the helper footprint`)
  for (const collectMatch of roomBody.matchAll(/\{\s*x:\s*(\d+),\s*y:\s*(\d+),\s*nodeId:\s*'([^']+)',\s*label:\s*'([^']+)'\s*\}/g)) {
    const collect = { x: Number(collectMatch[1]), y: Number(collectMatch[2]), id: collectMatch[3] }
    assert.ok(isFootprintPointWalkable(map, collect, HOSPITAL_WORKFLOW_COURIER_SAFE_RADIUS_PX), `${roomKey} workflow collect point ${collect.id} must be safe`)
    const collectPath = findFootprintRegionPath(map, home, collect, HOSPITAL_WORKFLOW_COURIER_SAFE_RADIUS_PX)
    if (collectPath.length > 0) {
      assert.ok(isFootprintPathWalkable(map, [home, ...collectPath], HOSPITAL_WORKFLOW_COURIER_SAFE_RADIUS_PX), `${roomKey} workflow home -> ${collect.id} must not cross walls or furniture`)
    } else {
      assert.match(
        officeStateSource,
        /courier\.path = this\.resolveHospitalWorkflowPath\(\{ x: courier\.x, y: courier\.y \}, next\)/,
        `${roomKey} workflow must keep helpers in place when a local collection point is not safely routable`,
      )
    }
  }
  const routePoints = [...roomBody.matchAll(/demoRouteToMain:\s*\[([\s\S]*?)\]/g)]
  assert.ok(routePoints.length > 0, `${roomKey} workflow should declare an explicit visible corridor route to main`)
  assert.match(roomBody, /demoRouteToMain:[\s\S]*hospital-workflow-general-door/, `${roomKey} route should enter main through the visible general consultation doorway`)
}

const bodyOccluderProbe = map.occluders.find((occluder) => occluder.points.length >= 3)
assert.ok(bodyOccluderProbe, 'hospital map should include at least one foreground occluder probe')
{
  const minX = Math.min(...bodyOccluderProbe.points.map((point) => point.x))
  const maxX = Math.max(...bodyOccluderProbe.points.map((point) => point.x))
  const minY = Math.min(...bodyOccluderProbe.points.map((point) => point.y))
  const maxY = Math.max(...bodyOccluderProbe.points.map((point) => point.y))
  const footBehind = { x: (minX + maxX) / 2, y: Math.max(minY, maxY - 2) }
  const footInFront = { x: (minX + maxX) / 2, y: maxY + 18 }
  const bodyBounds = { minX, maxX, minY, maxY: footInFront.y }
  assert.ok(
    getOccludersForCharacterBounds(map, footBehind, bodyBounds).some((occluder) => occluder.id === bodyOccluderProbe.id),
    'foreground occlusion should trigger when the character foot point is above the occluder bottom edge and the body overlaps it',
  )
  assert.equal(
    getOccludersForCharacterBounds(map, footInFront, bodyBounds).some((occluder) => occluder.id === bodyOccluderProbe.id),
    false,
    'foreground occlusion should not trigger when the character foot point is below the occluder bottom edge',
  )
}
