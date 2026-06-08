import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'

const args = new Map()
for (let i = 2; i < process.argv.length; i += 2) {
  args.set(process.argv[i], process.argv[i + 1])
}

const maskPath = args.get('--mask') ?? 'tmp/image-1780145206706.png'
const outputJsonPath = args.get('--out') ?? 'tmp/hospital-mask-contours.json'
const previewPath = args.get('--preview') ?? 'tmp/hospital-mask-contours-preview.png'
const minArea = Number(args.get('--min-area') ?? 256)
const simplifyTolerance = Number(args.get('--tolerance') ?? 4)

function isGreen(r, g, b) {
  return g >= 160 && g > r * 1.75 && g > b * 1.6
}

function isRed(r, g, b) {
  return r >= 130 && r > g * 1.35 && r > b * 1.35
}

function isYellow(r, g, b) {
  return r >= 170 && g >= 140 && b <= 120 && Math.abs(r - g) <= 95
}

function classifyMask(data, width, height, classifier) {
  const mask = new Uint8Array(width * height)
  let count = 0
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = (y * width + x) * 4
      if (!classifier(data[index], data[index + 1], data[index + 2])) continue
      mask[y * width + x] = 1
      count += 1
    }
  }
  return { mask, count }
}

function traceComponents(mask, width, height, minPixels) {
  const visited = new Uint8Array(width * height)
  const components = []
  const queue = new Int32Array(width * height)

  for (let start = 0; start < mask.length; start += 1) {
    if (!mask[start] || visited[start]) continue
    let qh = 0
    let qt = 0
    let area = 0
    let minX = width
    let minY = height
    let maxX = 0
    let maxY = 0
    const pixels = []
    queue[qt] = start
    qt += 1
    visited[start] = 1

    while (qh < qt) {
      const current = queue[qh]
      qh += 1
      pixels.push(current)
      area += 1
      const x = current % width
      const y = Math.floor(current / width)
      if (x < minX) minX = x
      if (y < minY) minY = y
      if (x > maxX) maxX = x
      if (y > maxY) maxY = y

      const neighbors = [
        current - 1,
        current + 1,
        current - width,
        current + width,
      ]
      for (const next of neighbors) {
        if (next < 0 || next >= mask.length || visited[next] || !mask[next]) continue
        const nx = next % width
        const ny = Math.floor(next / width)
        if (Math.abs(nx - x) + Math.abs(ny - y) !== 1) continue
        visited[next] = 1
        queue[qt] = next
        qt += 1
      }
    }

    if (area >= minPixels) components.push({ pixels, area, minX, minY, maxX, maxY })
  }
  return components
}

function edgeKey(a, b) {
  return `${a.x},${a.y}|${b.x},${b.y}`
}

function pointKey(p) {
  return `${p.x},${p.y}`
}

function componentBoundaryLoops(component, mask, width, height) {
  const edges = []
  for (const pixel of component.pixels) {
    const x = pixel % width
    const y = Math.floor(pixel / width)
    if (y === 0 || !mask[(y - 1) * width + x]) edges.push([{ x, y }, { x: x + 1, y }])
    if (x === width - 1 || !mask[y * width + x + 1]) edges.push([{ x: x + 1, y }, { x: x + 1, y: y + 1 }])
    if (y === height - 1 || !mask[(y + 1) * width + x]) edges.push([{ x: x + 1, y: y + 1 }, { x, y: y + 1 }])
    if (x === 0 || !mask[y * width + x - 1]) edges.push([{ x, y: y + 1 }, { x, y }])
  }

  const outgoing = new Map()
  for (const [from, to] of edges) {
    const key = pointKey(from)
    if (!outgoing.has(key)) outgoing.set(key, [])
    outgoing.get(key).push(to)
  }

  const used = new Set()
  const loops = []
  for (const [from, to] of edges) {
    const firstKey = edgeKey(from, to)
    if (used.has(firstKey)) continue
    const loop = [from]
    let current = from
    let next = to
    used.add(firstKey)
    let guard = 0
    while (guard < edges.length + 8) {
      guard += 1
      loop.push(next)
      if (next.x === loop[0].x && next.y === loop[0].y) break
      const candidates = outgoing.get(pointKey(next)) ?? []
      let selected = null
      for (const candidate of candidates) {
        const key = edgeKey(next, candidate)
        if (!used.has(key)) {
          selected = candidate
          break
        }
      }
      if (!selected) break
      current = next
      next = selected
      used.add(edgeKey(current, next))
    }
    if (loop.length >= 4 && loop[loop.length - 1].x === loop[0].x && loop[loop.length - 1].y === loop[0].y) {
      loop.pop()
      loops.push(loop)
    }
  }
  return loops
}

function perpendicularDistance(point, start, end) {
  const dx = end.x - start.x
  const dy = end.y - start.y
  if (dx === 0 && dy === 0) return Math.hypot(point.x - start.x, point.y - start.y)
  return Math.abs(dy * point.x - dx * point.y + end.x * start.y - end.y * start.x) / Math.hypot(dx, dy)
}

function rdp(points, tolerance) {
  if (points.length <= 2) return points
  let maxDistance = 0
  let index = 0
  const end = points.length - 1
  for (let i = 1; i < end; i += 1) {
    const distance = perpendicularDistance(points[i], points[0], points[end])
    if (distance > maxDistance) {
      index = i
      maxDistance = distance
    }
  }
  if (maxDistance <= tolerance) return [points[0], points[end]]
  return [
    ...rdp(points.slice(0, index + 1), tolerance).slice(0, -1),
    ...rdp(points.slice(index), tolerance),
  ]
}

function simplifyLoop(loop, tolerance) {
  if (loop.length <= 4) return loop
  const closed = [...loop, loop[0]]
  const simplified = rdp(closed, tolerance)
  const withoutDuplicate = simplified.slice(0, -1)
  return withoutDuplicate.length >= 3 ? withoutDuplicate : loop
}

function polygonArea(points) {
  let sum = 0
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    sum += (points[j].x * points[i].y) - (points[i].x * points[j].y)
  }
  return Math.abs(sum / 2)
}

function extractLayer({ name, mask, count, width, height, minArea, tolerance }) {
  const components = traceComponents(mask, width, height, minArea)
  const polygons = []
  let componentIndex = 0
  for (const component of components) {
    componentIndex += 1
    const loops = componentBoundaryLoops(component, mask, width, height)
    const outerLoops = loops
      .map((loop) => simplifyLoop(loop, tolerance))
      .filter((loop) => polygonArea(loop) >= minArea)
      .sort((a, b) => polygonArea(b) - polygonArea(a))
    if (outerLoops.length === 0) continue
    const loop = outerLoops[0]
    polygons.push({
      id: `${name}-${componentIndex}`,
      points: loop.map((point) => ({ x: point.x, y: point.y })),
      sourceAreaPx: component.area,
      bounds: {
        x: component.minX,
        y: component.minY,
        w: component.maxX - component.minX + 1,
        h: component.maxY - component.minY + 1,
      },
    })
  }
  return { count, components: components.length, polygons }
}

function stripMetadata(polygons) {
  return polygons.map(({ id, points }) => ({ id, points }))
}

function toOccluders(polygons) {
  return polygons.map(({ id, points }) => ({
    id,
    zY: Math.min(...points.map((point) => point.y)),
    points,
  }))
}

function svgPreview({ width, height, walkable, blocked, occluders }) {
  const poly = (polygon, fill, stroke) => `<polygon points="${polygon.points.map((p) => `${p.x},${p.y}`).join(' ')}" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
<rect width="${width}" height="${height}" fill="#181818"/>
${walkable.map((p) => poly(p, 'rgba(0,255,0,0.55)', '#00ff00')).join('\n')}
${blocked.map((p) => poly(p, 'rgba(255,0,0,0.6)', '#ff0000')).join('\n')}
${occluders.map((p) => poly(p, 'rgba(255,255,0,0.75)', '#ffff00')).join('\n')}
</svg>`
}

const image = sharp(maskPath).ensureAlpha()
const metadata = await image.metadata()
if (metadata.width !== 3840 || metadata.height !== 2160) {
  throw new Error(`Mask must be exactly 3840x2160. Actual: ${metadata.width}x${metadata.height}`)
}
const { data, info } = await image.raw().toBuffer({ resolveWithObject: true })
const width = info.width
const height = info.height

const green = classifyMask(data, width, height, isGreen)
const red = classifyMask(data, width, height, isRed)
const yellow = classifyMask(data, width, height, isYellow)

const walkableLayer = extractLayer({ name: 'walkable-contour', mask: green.mask, count: green.count, width, height, minArea, tolerance: simplifyTolerance })
const blockedLayer = extractLayer({ name: 'blocked-contour', mask: red.mask, count: red.count, width, height, minArea, tolerance: simplifyTolerance })
const occluderLayer = extractLayer({ name: 'occluder-contour', mask: yellow.mask, count: yellow.count, width, height, minArea, tolerance: simplifyTolerance })

const walkablePolygons = stripMetadata(walkableLayer.polygons)
const collisionPolygons = stripMetadata(blockedLayer.polygons)
const occluders = toOccluders(occluderLayer.polygons)

const result = {
  source: {
    maskPath: path.resolve(maskPath),
    width,
    height,
    method: 'pixel-connected-components-boundary-contours',
    minArea,
    simplifyTolerance,
    rawPixels: {
      green: green.count,
      red: red.count,
      yellow: yellow.count,
    },
    components: {
      walkable: walkableLayer.components,
      blocked: blockedLayer.components,
      occluder: occluderLayer.components,
    },
    polygons: {
      walkable: walkablePolygons.length,
      blocked: collisionPolygons.length,
      occluders: occluders.length,
    },
  },
  walkablePolygons,
  collisionPolygons,
  occluders,
}

fs.mkdirSync(path.dirname(outputJsonPath), { recursive: true })
fs.writeFileSync(outputJsonPath, `${JSON.stringify(result, null, 2)}\n`, 'utf8')
fs.writeFileSync(previewPath, svgPreview({ width, height, walkable: walkablePolygons, blocked: collisionPolygons, occluders }), 'utf8')

console.log(`mask=${path.resolve(maskPath)}`)
console.log(`json=${path.resolve(outputJsonPath)}`)
console.log(`preview=${path.resolve(previewPath)}`)
console.log(`raw green=${green.count} red=${red.count} yellow=${yellow.count}`)
console.log(`components walkable=${walkableLayer.components} blocked=${blockedLayer.components} occluder=${occluderLayer.components}`)
console.log(`polygons walkable=${walkablePolygons.length} blocked=${collisionPolygons.length} occluders=${occluders.length}`)
