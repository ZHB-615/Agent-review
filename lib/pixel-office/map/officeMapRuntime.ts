import type { Direction } from '../types'

export interface MapPoint {
  x: number
  y: number
}

export interface MapPolygon {
  id: string
  points: MapPoint[]
}

export interface MapWaypoint extends MapPoint {
  id: string
  label?: string
}

export interface MapEdge {
  from: string
  to: string
}

export interface MapDock extends MapPoint {
  id: string
  label?: string
  facingDir: Direction
  waypointId?: string
  visualMode?: 'standing' | 'desk' | 'seated'
  visualOffsetX?: number
  visualOffsetY?: number
}

export interface MapOccluder extends MapPolygon {
  zY: number
}

export interface OfficeMapDefinition {
  id: string
  imageSize: { width: number; height: number }
  agentSafeRadiusPx: number
  walkablePolygons: MapPolygon[]
  collisionPolygons: MapPolygon[]
  waypoints: MapWaypoint[]
  edges: MapEdge[]
  roleDocks: Record<string, MapDock>
  semanticDocks?: Record<string, MapDock[]>
  customDocks?: MapDock[]
  occluders: MapOccluder[]
  hospitalWorkflowRoutes?: Partial<Record<'imaging' | 'lab' | 'pharmacy' | 'treatment', MapPoint[]>>
  hospitalWorkflowPatrolStops?: Partial<Record<'imaging' | 'lab' | 'pharmacy' | 'treatment', MapPoint[]>>
}

export interface ResolvedMapPath {
  points: Array<MapPoint & { nodeId?: string }>
  dock: MapDock
}

const SEGMENT_WALKABLE_SAMPLE_STEP_PX = 12
const AGENT_FOOTPRINT_SAMPLE_STEP_PX = 10
const AGENT_FOOTPRINT_X_SCALE = 0.22
const AGENT_FOOTPRINT_Y_SCALE = 0.12
const AGENT_FOOTPRINT_MAX_X_PX = 18
const AGENT_FOOTPRINT_MAX_Y_PX = 10
const AGENT_SAFE_POINT_SEARCH_RADIUS_PX = 320
const AGENT_SAFE_POINT_SEARCH_STEP_PX = 4
const FOOTPRINT_GRID_PATH_STEP_PX = 16
const FOOTPRINT_GRID_PATH_MAX_NODES = 42000

function positiveHash(value: string): number {
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

export function pointInPolygon(point: MapPoint, polygon: MapPolygon): boolean {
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

export function isPointWalkable(map: OfficeMapDefinition, point: MapPoint): boolean {
  const inWalkable = map.walkablePolygons.length === 0 ||
    map.walkablePolygons.some((polygon) => pointInPolygon(point, polygon))
  if (!inWalkable) return false
  return !map.collisionPolygons.some((polygon) => pointInPolygon(point, polygon))
}

function getAgentFootprintRadii(map: OfficeMapDefinition): { x: number; y: number } {
  const radius = Math.max(0, map.agentSafeRadiusPx)
  return getFootprintRadiiForSafeRadius(radius)
}

function getFootprintRadiiForSafeRadius(radius: number): { x: number; y: number } {
  if (radius <= 0) return { x: 0, y: 0 }
  return {
    x: Math.min(AGENT_FOOTPRINT_MAX_X_PX, Math.max(6, radius * AGENT_FOOTPRINT_X_SCALE)),
    y: Math.min(AGENT_FOOTPRINT_MAX_Y_PX, Math.max(4, radius * AGENT_FOOTPRINT_Y_SCALE)),
  }
}

function footprintSamplesForRadii(point: MapPoint, radii: { x: number; y: number }): MapPoint[] {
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

function agentFootprintSamples(map: OfficeMapDefinition, point: MapPoint): MapPoint[] {
  return footprintSamplesForRadii(point, getAgentFootprintRadii(map))
}

export function isAgentPointWalkable(map: OfficeMapDefinition, point: MapPoint): boolean {
  return agentFootprintSamples(map, point).every((sample) => isPointWalkable(map, sample))
}

export function isFootprintPointWalkable(
  map: OfficeMapDefinition,
  point: MapPoint,
  safeRadiusPx: number,
): boolean {
  return footprintSamplesForRadii(point, getFootprintRadiiForSafeRadius(Math.max(0, safeRadiusPx)))
    .every((sample) => isPointWalkable(map, sample))
}

export function findNearestAgentWalkablePoint(
  map: OfficeMapDefinition,
  point: MapPoint,
  maxRadius = AGENT_SAFE_POINT_SEARCH_RADIUS_PX,
): MapPoint | null {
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

export function findNearestFootprintWalkablePoint(
  map: OfficeMapDefinition,
  point: MapPoint,
  safeRadiusPx: number,
  maxRadius = AGENT_SAFE_POINT_SEARCH_RADIUS_PX,
): MapPoint | null {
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

export function findLocalAgentPatrolTarget(
  map: OfficeMapDefinition,
  from: MapPoint,
  seed = 0,
): MapPoint | null {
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

function distance(a: MapPoint, b: MapPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

function orientation(a: MapPoint, b: MapPoint, c: MapPoint): number {
  return (b.y - a.y) * (c.x - b.x) - (b.x - a.x) * (c.y - b.y)
}

function onSegment(a: MapPoint, b: MapPoint, c: MapPoint): boolean {
  return b.x <= Math.max(a.x, c.x) && b.x >= Math.min(a.x, c.x) &&
    b.y <= Math.max(a.y, c.y) && b.y >= Math.min(a.y, c.y)
}

function segmentsIntersect(a: MapPoint, b: MapPoint, c: MapPoint, d: MapPoint): boolean {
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

export function segmentIntersectsPolygon(a: MapPoint, b: MapPoint, polygon: MapPolygon): boolean {
  if (pointInPolygon(a, polygon) || pointInPolygon(b, polygon)) return true
  const points = polygon.points
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    if (segmentsIntersect(a, b, points[j], points[i])) return true
  }
  return false
}

function segmentStaysInsideWalkable(map: OfficeMapDefinition, a: MapPoint, b: MapPoint): boolean {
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

function segmentStaysInsideAgentWalkable(map: OfficeMapDefinition, a: MapPoint, b: MapPoint): boolean {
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

function segmentStaysInsideFootprintWalkable(
  map: OfficeMapDefinition,
  a: MapPoint,
  b: MapPoint,
  safeRadiusPx: number,
): boolean {
  if (map.walkablePolygons.length === 0) return true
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

function canTravelDirectly(map: OfficeMapDefinition, a: MapPoint, b: MapPoint): boolean {
  if (!isPointWalkable(map, a) || !isPointWalkable(map, b)) return false
  if (!segmentStaysInsideWalkable(map, a, b)) return false
  return !map.collisionPolygons.some((polygon) => segmentIntersectsPolygon(a, b, polygon))
}

function canAgentTravelDirectly(map: OfficeMapDefinition, a: MapPoint, b: MapPoint): boolean {
  if (!isAgentPointWalkable(map, a) || !isAgentPointWalkable(map, b)) return false
  if (!segmentStaysInsideAgentWalkable(map, a, b)) return false
  return !map.collisionPolygons.some((polygon) => segmentIntersectsPolygon(a, b, polygon))
}

function canFootprintTravelDirectly(
  map: OfficeMapDefinition,
  a: MapPoint,
  b: MapPoint,
  safeRadiusPx: number,
): boolean {
  if (!isFootprintPointWalkable(map, a, safeRadiusPx) || !isFootprintPointWalkable(map, b, safeRadiusPx)) return false
  if (!segmentStaysInsideFootprintWalkable(map, a, b, safeRadiusPx)) return false
  return true
}

export function isPathWalkable(map: OfficeMapDefinition, points: MapPoint[]): boolean {
  if (points.length === 0) return true
  if (!points.every((point) => isPointWalkable(map, point))) return false
  for (let index = 1; index < points.length; index += 1) {
    if (!canTravelDirectly(map, points[index - 1], points[index])) return false
  }
  return true
}

export function isAgentPathWalkable(map: OfficeMapDefinition, points: MapPoint[]): boolean {
  if (points.length === 0) return true
  if (!points.every((point) => isAgentPointWalkable(map, point))) return false
  for (let index = 1; index < points.length; index += 1) {
    if (!canAgentTravelDirectly(map, points[index - 1], points[index])) return false
  }
  return true
}

export function isFootprintPathWalkable(
  map: OfficeMapDefinition,
  points: MapPoint[],
  safeRadiusPx: number,
): boolean {
  if (points.length === 0) return true
  if (!points.every((point) => isFootprintPointWalkable(map, point, safeRadiusPx))) return false
  for (let index = 1; index < points.length; index += 1) {
    if (!canFootprintTravelDirectly(map, points[index - 1], points[index], safeRadiusPx)) return false
  }
  return true
}

function nearestWaypoint(map: OfficeMapDefinition, point: MapPoint): MapWaypoint | null {
  let best: MapWaypoint | null = null
  let bestDistance = Number.POSITIVE_INFINITY
  for (const waypoint of map.waypoints) {
    const d = distance(point, waypoint)
    if (d < bestDistance) {
      best = waypoint
      bestDistance = d
    }
  }
  return best
}

function waypointById(map: OfficeMapDefinition): Map<string, MapWaypoint> {
  return new Map(map.waypoints.map((waypoint) => [waypoint.id, waypoint]))
}

function adjacency(map: OfficeMapDefinition): Map<string, string[]> {
  const result = new Map<string, string[]>()
  for (const waypoint of map.waypoints) result.set(waypoint.id, [])
  for (const edge of map.edges) {
    result.get(edge.from)?.push(edge.to)
    result.get(edge.to)?.push(edge.from)
  }
  return result
}

export function findWaypointPath(map: OfficeMapDefinition, startId: string, targetId: string): MapWaypoint[] {
  const nodes = waypointById(map)
  if (!nodes.has(startId) || !nodes.has(targetId)) return []
  if (startId === targetId) return [nodes.get(startId)!]

  const open = new Set<string>([startId])
  const cameFrom = new Map<string, string>()
  const gScore = new Map<string, number>([[startId, 0]])
  const fScore = new Map<string, number>([[startId, distance(nodes.get(startId)!, nodes.get(targetId)!)]])
  const links = adjacency(map)

  while (open.size > 0) {
    let current = [...open][0]
    for (const candidate of open) {
      if ((fScore.get(candidate) ?? Number.POSITIVE_INFINITY) < (fScore.get(current) ?? Number.POSITIVE_INFINITY)) {
        current = candidate
      }
    }
    if (current === targetId) {
      const path = [current]
      while (cameFrom.has(path[0])) path.unshift(cameFrom.get(path[0])!)
      return path.map((id) => nodes.get(id)!)
    }
    open.delete(current)
    for (const next of links.get(current) ?? []) {
      const tentative = (gScore.get(current) ?? Number.POSITIVE_INFINITY) +
        distance(nodes.get(current)!, nodes.get(next)!)
      if (tentative >= (gScore.get(next) ?? Number.POSITIVE_INFINITY)) continue
      cameFrom.set(next, current)
      gScore.set(next, tentative)
      fScore.set(next, tentative + distance(nodes.get(next)!, nodes.get(targetId)!))
      open.add(next)
    }
  }

  return []
}

export function smoothPath(map: OfficeMapDefinition, points: MapPoint[]): MapPoint[] {
  if (points.length <= 2) return points
  const result: MapPoint[] = [points[0]]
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

export function findRegionPath(map: OfficeMapDefinition, from: MapPoint, to: MapPoint): MapPoint[] {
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
  const links = new Map<string, string[]>()
  for (const node of candidates) links.set(node.id, [])
  for (let i = 0; i < candidates.length; i += 1) {
    for (let j = i + 1; j < candidates.length; j += 1) {
      if (!canAgentTravelDirectly(map, candidates[i], candidates[j])) continue
      links.get(candidates[i].id)?.push(candidates[j].id)
      links.get(candidates[j].id)?.push(candidates[i].id)
    }
  }

  const open = new Set<string>(['__start'])
  const cameFrom = new Map<string, string>()
  const gScore = new Map<string, number>([['__start', 0]])
  const fScore = new Map<string, number>([['__start', distance(start, target)]])

  while (open.size > 0) {
    let current = [...open][0]
    for (const candidate of open) {
      if ((fScore.get(candidate) ?? Number.POSITIVE_INFINITY) < (fScore.get(current) ?? Number.POSITIVE_INFINITY)) {
        current = candidate
      }
    }
    if (current === '__target') {
      const ids = [current]
      while (cameFrom.has(ids[0])) ids.unshift(cameFrom.get(ids[0])!)
      return smoothPath(map, ids.slice(1).map((id) => nodeById.get(id)!))
    }
    open.delete(current)
    for (const next of links.get(current) ?? []) {
      const tentative = (gScore.get(current) ?? Number.POSITIVE_INFINITY) +
        distance(nodeById.get(current)!, nodeById.get(next)!)
      if (tentative >= (gScore.get(next) ?? Number.POSITIVE_INFINITY)) continue
      cameFrom.set(next, current)
      gScore.set(next, tentative)
      fScore.set(next, tentative + distance(nodeById.get(next)!, target))
      open.add(next)
    }
  }

  return []
}

export function findFootprintRegionPath(
  map: OfficeMapDefinition,
  from: MapPoint,
  to: MapPoint,
  safeRadiusPx: number,
): MapPoint[] {
  const start = findNearestFootprintWalkablePoint(map, from, safeRadiusPx)
  const target = findNearestFootprintWalkablePoint(map, to, safeRadiusPx)
  if (!start || !target) return []
  if (canFootprintTravelDirectly(map, start, target, safeRadiusPx)) return start === from ? [target] : [start, target]
  const candidates = [
    { id: '__start', x: start.x, y: start.y },
    { id: '__target', x: target.x, y: target.y },
    ...map.waypoints.filter((point) => isFootprintPointWalkable(map, point, safeRadiusPx)),
  ]
  const nodeById = new Map(candidates.map((point) => [point.id, point]))
  const links = new Map<string, string[]>()
  for (const node of candidates) links.set(node.id, [])
  for (let i = 0; i < candidates.length; i += 1) {
    for (let j = i + 1; j < candidates.length; j += 1) {
      if (!canFootprintTravelDirectly(map, candidates[i], candidates[j], safeRadiusPx)) continue
      links.get(candidates[i].id)?.push(candidates[j].id)
      links.get(candidates[j].id)?.push(candidates[i].id)
    }
  }

  const open = new Set<string>(['__start'])
  const cameFrom = new Map<string, string>()
  const gScore = new Map<string, number>([['__start', 0]])
  const fScore = new Map<string, number>([['__start', distance(start, target)]])

  while (open.size > 0) {
    let current = [...open][0]
    for (const candidate of open) {
      if ((fScore.get(candidate) ?? Number.POSITIVE_INFINITY) < (fScore.get(current) ?? Number.POSITIVE_INFINITY)) {
        current = candidate
      }
    }
    if (current === '__target') {
      const ids = [current]
      while (cameFrom.has(ids[0])) ids.unshift(cameFrom.get(ids[0])!)
      return ids.slice(1).map((id) => nodeById.get(id)!)
    }
    open.delete(current)
    for (const next of links.get(current) ?? []) {
      const tentative = (gScore.get(current) ?? Number.POSITIVE_INFINITY) +
        distance(nodeById.get(current)!, nodeById.get(next)!)
      if (tentative >= (gScore.get(next) ?? Number.POSITIVE_INFINITY)) continue
      cameFrom.set(next, current)
      gScore.set(next, tentative)
      fScore.set(next, tentative + distance(nodeById.get(next)!, target))
      open.add(next)
    }
  }

  return findFootprintGridPath(map, start, target, safeRadiusPx)
}

function findFootprintGridPath(
  map: OfficeMapDefinition,
  start: MapPoint,
  target: MapPoint,
  safeRadiusPx: number,
): MapPoint[] {
  const step = FOOTPRINT_GRID_PATH_STEP_PX
  const minCol = 0
  const maxCol = Math.ceil(map.imageSize.width / step)
  const minRow = 0
  const maxRow = Math.ceil(map.imageSize.height / step)
  if ((maxCol - minCol + 1) * (maxRow - minRow + 1) > FOOTPRINT_GRID_PATH_MAX_NODES) return []

  const keyFor = (col: number, row: number) => `${col},${row}`
  const pointFor = (col: number, row: number): MapPoint => ({
    x: Math.max(0, Math.min(map.imageSize.width, col * step)),
    y: Math.max(0, Math.min(map.imageSize.height, row * step)),
  })
  const nearestCell = (point: MapPoint) => ({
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
  const open = new Set<string>([startWalkableKey])
  const queue = [startWalkableKey]
  const cameFrom = new Map<string, string>()
  const pointCache = new Map<string, MapPoint>([[startWalkableKey, start], [targetKey, target]])
  const walkableCache = new Map<string, boolean>()
  const cellPoint = (key: string): MapPoint => {
    const cached = pointCache.get(key)
    if (cached) return cached
    const [col, row] = key.split(',').map(Number)
    const point = pointFor(col!, row!)
    pointCache.set(key, point)
    return point
  }
  const isCellWalkable = (key: string): boolean => {
    const cached = walkableCache.get(key)
    if (cached !== undefined) return cached
    const point = cellPoint(key)
    const walkable = isFootprintPointWalkable(map, point, safeRadiusPx)
    walkableCache.set(key, walkable)
    return walkable
  }

  while (open.size > 0) {
    const current = queue.shift()
    if (!current) break
    open.delete(current)
    if (current === targetKey || canFootprintTravelDirectly(map, cellPoint(current), target, safeRadiusPx)) {
      const keys = [current]
      while (cameFrom.has(keys[0])) keys.unshift(cameFrom.get(keys[0])!)
      const points = keys.slice(1).map((key) => cellPoint(key))
      points.push(target)
      return points
    }
    const [col, row] = current.split(',').map(Number)
    for (let dCol = -1; dCol <= 1; dCol += 1) {
      for (let dRow = -1; dRow <= 1; dRow += 1) {
        if (dCol === 0 && dRow === 0) continue
        const nextCol = col! + dCol
        const nextRow = row! + dRow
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

function smoothFootprintPath(map: OfficeMapDefinition, points: MapPoint[], safeRadiusPx: number): MapPoint[] {
  if (points.length <= 2) return points
  const result: MapPoint[] = [points[0]]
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

export function getOccludersForPoint(map: OfficeMapDefinition, point: MapPoint): MapOccluder[] {
  return map.occluders
    .filter((occluder) => point.y < getPolygonBottomY(occluder) && pointInPolygon(point, occluder))
    .sort((a, b) => a.zY - b.zY)
}

export function getPolygonBottomY(polygon: MapPolygon): number {
  return Math.max(...polygon.points.map((point) => point.y))
}

function polygonIntersectsRect(
  polygon: MapPolygon,
  rect: { minX: number; minY: number; maxX: number; maxY: number },
): boolean {
  const rectCorners = [
    { x: rect.minX, y: rect.minY },
    { x: rect.maxX, y: rect.minY },
    { x: rect.maxX, y: rect.maxY },
    { x: rect.minX, y: rect.maxY },
  ]
  if (polygon.points.some((point) => point.x >= rect.minX && point.x <= rect.maxX && point.y >= rect.minY && point.y <= rect.maxY)) return true
  if (rectCorners.some((point) => pointInPolygon(point, polygon))) return true
  const rectEdges = rectCorners.map((point, index) => [point, rectCorners[(index + 1) % rectCorners.length]] as const)
  for (let index = 0; index < polygon.points.length; index += 1) {
    const a = polygon.points[index]
    const b = polygon.points[(index + 1) % polygon.points.length]
    if (rectEdges.some(([rectA, rectB]) => segmentsIntersect(a, b, rectA, rectB))) return true
  }
  return false
}

export function getOccludersForCharacterBounds(
  map: OfficeMapDefinition,
  footPoint: MapPoint,
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
): MapOccluder[] {
  return map.occluders
    .filter((occluder) => footPoint.y < getPolygonBottomY(occluder) && polygonIntersectsRect(occluder, bounds))
    .sort((a, b) => a.zY - b.zY)
}

export function resolveSemanticDock(map: OfficeMapDefinition, roleKey: string): MapDock | null {
  const candidates = [
    ...(map.semanticDocks?.[roleKey] ?? []),
    ...(roleKey !== 'fallback' ? map.semanticDocks?.fallback ?? [] : []),
    map.roleDocks[roleKey],
    roleKey !== 'fallback' ? map.roleDocks.fallback : undefined,
  ].filter((dock): dock is MapDock => Boolean(dock))
  const dock = candidates.find((candidate) => findNearestAgentWalkablePoint(map, candidate, 160)) ?? null
  if (!dock) return null
  const safePoint = findNearestAgentWalkablePoint(map, dock, 160)
  return safePoint ? { ...dock, x: safePoint.x, y: safePoint.y } : null
}

export function resolveMapPath(map: OfficeMapDefinition, from: MapPoint, roleKey: string): ResolvedMapPath | null {
  const dock = resolveSemanticDock(map, roleKey)
  if (!dock) return null
  return resolveMapPathToDock(map, from, dock)
}

export function resolveCustomMapPath(map: OfficeMapDefinition, from: MapPoint, customKey: string): ResolvedMapPath | null {
  const docks = map.customDocks ?? map.semanticDocks?.fallback ?? [map.roleDocks.fallback].filter((dock): dock is MapDock => Boolean(dock))
  if (docks.length === 0) return null
  const startIndex = positiveHash(customKey) % docks.length
  for (let offset = 0; offset < docks.length; offset += 1) {
    const candidate = docks[(startIndex + offset) % docks.length]
    const safePoint = findNearestAgentWalkablePoint(map, candidate, 160)
    if (!safePoint) continue
    const dock = { ...candidate, x: safePoint.x, y: safePoint.y }
    const resolved = resolveMapPathToDock(map, from, dock)
    if (resolved) return resolved
  }
  return null
}

function resolveMapPathToDock(map: OfficeMapDefinition, from: MapPoint, dock: MapDock): ResolvedMapPath | null {
  const regionPath = findRegionPath(map, from, dock)
  if (regionPath.length > 0 && isAgentPathWalkable(map, [from, ...regionPath])) return { points: regionPath, dock }

  const start = nearestWaypoint(map, from)
  const target = dock.waypointId ? waypointById(map).get(dock.waypointId) ?? null : nearestWaypoint(map, dock)
  if (!start || !target) return null

  const waypointPath = findWaypointPath(map, start.id, target.id)
  if (waypointPath.length === 0) return null

  const points: Array<MapPoint & { nodeId?: string }> = [
    ...waypointPath
      .filter((point) => distance(point, from) > 2)
      .map((point) => ({ x: point.x, y: point.y, nodeId: point.id })),
    { x: dock.x, y: dock.y, nodeId: dock.id },
  ]

  return isAgentPathWalkable(map, [from, ...points]) ? { points, dock } : null
}
