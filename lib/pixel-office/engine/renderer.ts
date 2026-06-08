import { TileType, TILE_SIZE, CharacterState, Direction } from '../types'
import type { TileType as TileTypeVal, FurnitureInstance, Character, HospitalWorkflowCourier, SpriteData, Seat, FloorColor } from '../types'
import { getCachedSprite, getOutlineSprite } from '../sprites/spriteCache'
import { getCharacterSprites, BUBBLE_PERMISSION_SPRITE, BUBBLE_WAITING_SPRITE } from '../sprites/spriteData'
import { getCatSprites } from '../sprites/catSprites'
import { getCharacterSprite } from './characters'
import { renderMatrixEffect } from './matrixEffect'
import { getColorizedFloorSprite, hasFloorSprites, WALL_COLOR } from '../floorTiles'
import { hasWallSprites, getWallInstances, wallColorToHex } from '../wallTiles'
import type { BugEntity } from '../bugs/types'
import { renderBugs } from '../bugs/renderer'
import { getRoomOccupancy, ROOM_DEFINITIONS } from '../rooms/roomRegistry'
import type { OfficeTheme } from '../themes/officeThemes'
import { getBaseRenderMode, shouldUseImportedWallSprites } from '../rooms/baseRenderMode'
import { getRoomVisualProfile } from '../rooms/roomVisualProfiles'
import { getRoomShapeStyle } from '../rooms/roomShapes'
import { getNavigationDebugEdges, getNavigationNodes } from '../navigation/officeNavigation'
import { computeReferenceViewport, getReferenceAgentVisualScale } from '../referenceViewport'
import { getOccludersForCharacterBounds, getPolygonBottomY } from '../map/officeMapRuntime'
import type { MapOccluder } from '../map/officeMapRuntime'
import { getDistanceCycleFrame, getPatternFrame } from './animation'
import { resolveThemeAgentSpriteId } from './agentSpriteResolver'
import {
  CHARACTER_SITTING_OFFSET_PX,
  CHARACTER_Z_SORT_OFFSET,
  OUTLINE_Z_SORT_OFFSET,
  SELECTED_OUTLINE_ALPHA,
  HOVERED_OUTLINE_ALPHA,
  GHOST_PREVIEW_SPRITE_ALPHA,
  GHOST_PREVIEW_TINT_ALPHA,
  SELECTION_DASH_PATTERN,
  BUTTON_MIN_RADIUS,
  BUTTON_RADIUS_ZOOM_FACTOR,
  BUTTON_ICON_SIZE_FACTOR,
  BUTTON_LINE_WIDTH_MIN,
  BUTTON_LINE_WIDTH_ZOOM_FACTOR,
  BUBBLE_FADE_DURATION_SEC,
  BUBBLE_SITTING_OFFSET_PX,
  BUBBLE_VERTICAL_OFFSET_PX,
  FALLBACK_FLOOR_COLOR,
  SEAT_OWN_COLOR,
  SEAT_AVAILABLE_COLOR,
  SEAT_BUSY_COLOR,
  GRID_LINE_COLOR,
  VOID_TILE_OUTLINE_COLOR,
  VOID_TILE_DASH_PATTERN,
  GHOST_BORDER_HOVER_FILL,
  GHOST_BORDER_HOVER_STROKE,
  GHOST_BORDER_STROKE,
  GHOST_VALID_TINT,
  GHOST_INVALID_TINT,
  SELECTION_HIGHLIGHT_COLOR,
  DELETE_BUTTON_BG,
  ROTATE_BUTTON_BG,
  HEATMAP_CELL_SIZE,
  HEATMAP_CELL_GAP,
  HEATMAP_BOTTOM_MARGIN,
} from '../constants'

// ── GitHub Contribution Heatmap ─────────────────────────────────

export interface ContributionDay { count: number; date: string }
export interface ContributionWeek { days: ContributionDay[] }
export interface ContributionData { weeks: ContributionWeek[]; username: string }
export interface ReferenceAgentSpriteSet {
  id: string
  front: HTMLImageElement
  side: HTMLImageElement
  back: HTMLImageElement
  walkFront?: HTMLImageElement
  walkSide?: HTMLImageElement
  walkBack?: HTMLImageElement
  walkFrontFrames?: HTMLImageElement[]
  walkSideFrames?: HTMLImageElement[]
  walkBackFrames?: HTMLImageElement[]
  working?: HTMLImageElement
  seatedFront?: HTMLImageElement
  seatedSide?: HTMLImageElement
  seatedBack?: HTMLImageElement
}

interface ReferenceSpriteBounds {
  width: number
  height: number
  minX: number
  minY: number
  maxX: number
  maxY: number
}

const ROOM_ACCENT_COLORS = {
  dispatch: '#ff9f3d',
  research: '#22f4d6',
  build: '#ff8a2a',
  test: '#2ea8ff',
  delivery: '#88f7c0',
  infra: '#17b8ff',
  meeting: '#ffb44a',
  rest: '#ffb44a',
} as const

const BASE_WALL_TOP = '#2f4054'
const BASE_WALL_SIDE = '#101926'
const BASE_VOID = '#050914'
const ROOM_DARK_FILLS = {
  dispatch: '#171b22',
  research: '#092a31',
  build: '#302016',
  test: '#071a33',
  delivery: '#15231b',
  infra: '#071b2b',
  meeting: '#201b1d',
  rest: '#201b1d',
} as const
const referenceSpriteBoundsCache = new WeakMap<HTMLImageElement, ReferenceSpriteBounds>()
const referenceSpriteSetWalkBoundsCache = new WeakMap<ReferenceAgentSpriteSet, ReferenceSpriteBounds>()
const HOSPITAL_REFERENCE_AGENT_RENDER_SCALE = 1.02
const HOSPITAL_WORKFLOW_COURIER_RENDER_SCALE = 0.92
const HOSPITAL_REFERENCE_LABEL_GAP_PX = 2
const HOSPITAL_WORKFLOW_BUBBLE_GAP_PX = 4

function isReferenceMaskGuidePixel(r: number, g: number, b: number): boolean {
  return g > 95 && g > r * 1.8 && g > b * 1.6
}

function getReferenceSpriteBounds(image: HTMLImageElement): ReferenceSpriteBounds {
  const cached = referenceSpriteBoundsCache.get(image)
  if (cached) return cached
  if (typeof document === 'undefined') {
    const fallback = { width: image.naturalWidth, height: image.naturalHeight, minX: 0, minY: 0, maxX: image.naturalWidth - 1, maxY: image.naturalHeight - 1 }
    referenceSpriteBoundsCache.set(image, fallback)
    return fallback
  }
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) {
    const fallback = { width: image.naturalWidth, height: image.naturalHeight, minX: 0, minY: 0, maxX: image.naturalWidth - 1, maxY: image.naturalHeight - 1 }
    referenceSpriteBoundsCache.set(image, fallback)
    return fallback
  }
  ctx.drawImage(image, 0, 0)
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data
  let minX = canvas.width
  let minY = canvas.height
  let maxX = -1
  let maxY = -1
  for (let y = 0; y < canvas.height; y += 1) {
    for (let x = 0; x < canvas.width; x += 1) {
      const pixelOffset = (y * canvas.width + x) * 4
      if (data[pixelOffset + 3] === 0) continue
      if (isReferenceMaskGuidePixel(data[pixelOffset], data[pixelOffset + 1], data[pixelOffset + 2])) continue
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
  }
  const bounds = maxX >= minX && maxY >= minY
    ? { width: maxX - minX + 1, height: maxY - minY + 1, minX, minY, maxX, maxY }
    : { width: image.naturalWidth, height: image.naturalHeight, minX: 0, minY: 0, maxX: image.naturalWidth - 1, maxY: image.naturalHeight - 1 }
  referenceSpriteBoundsCache.set(image, bounds)
  return bounds
}

function getReferenceSpriteSetWalkBounds(spriteSet: ReferenceAgentSpriteSet): ReferenceSpriteBounds {
  const cached = referenceSpriteSetWalkBoundsCache.get(spriteSet)
  if (cached) return cached
  const walkFrames = [
    ...(spriteSet.walkSideFrames ?? []),
    ...(spriteSet.walkFrontFrames ?? []),
    ...(spriteSet.walkBackFrames ?? []),
  ].filter(Boolean)
  if (walkFrames.length === 0) {
    const fallback = getReferenceSpriteBounds(spriteSet.front)
    referenceSpriteSetWalkBoundsCache.set(spriteSet, fallback)
    return fallback
  }
  const bounds = walkFrames.reduce<ReferenceSpriteBounds>((acc, frame) => {
    const frameBounds = getReferenceSpriteBounds(frame)
    return {
      width: Math.max(acc.width, frameBounds.width),
      height: Math.max(acc.height, frameBounds.height),
      minX: Math.min(acc.minX, frameBounds.minX),
      minY: Math.min(acc.minY, frameBounds.minY),
      maxX: Math.max(acc.maxX, frameBounds.maxX),
      maxY: Math.max(acc.maxY, frameBounds.maxY),
    }
  }, { width: 1, height: 1, minX: Number.POSITIVE_INFINITY, minY: Number.POSITIVE_INFINITY, maxX: 0, maxY: 0 })
  referenceSpriteSetWalkBoundsCache.set(spriteSet, bounds)
  return bounds
}

function traceRoomPlatformPath(
  ctx: CanvasRenderingContext2D,
  roomId: keyof typeof ROOM_ACCENT_COLORS,
  offsetX: number,
  offsetY: number,
  zoom: number,
): void {
  const s = TILE_SIZE * zoom
  const x = (col: number) => offsetX + col * s
  const y = (row: number) => offsetY + row * s

  ctx.beginPath()
  switch (roomId === 'meeting' ? 'rest' : roomId) {
    case 'dispatch':
      ctx.moveTo(x(1.0), y(2.6))
      ctx.lineTo(x(5.7), y(1.7))
      ctx.quadraticCurveTo(x(6.7), y(2.0), x(6.7), y(3.0))
      ctx.lineTo(x(6.7), y(8.2))
      ctx.lineTo(x(8.0), y(8.2))
      ctx.lineTo(x(8.0), y(10.5))
      ctx.lineTo(x(5.9), y(10.5))
      ctx.lineTo(x(5.9), y(12.2))
      ctx.lineTo(x(1.2), y(12.2))
      ctx.quadraticCurveTo(x(0.8), y(7.3), x(1.0), y(2.6))
      ctx.closePath()
      break
    case 'research':
      roundRect(ctx, x(7.8), y(1.8), s * 6.6, s * 11.0, s * 1.7)
      break
    case 'build':
      ctx.moveTo(x(15.2), y(2.0))
      ctx.lineTo(x(20.7), y(2.0))
      ctx.lineTo(x(20.7), y(4.8))
      ctx.lineTo(x(21.8), y(4.8))
      ctx.lineTo(x(21.8), y(10.9))
      ctx.lineTo(x(20.4), y(10.9))
      ctx.lineTo(x(20.4), y(12.4))
      ctx.lineTo(x(16.2), y(12.4))
      ctx.lineTo(x(16.2), y(10.8))
      ctx.lineTo(x(14.8), y(10.8))
      ctx.lineTo(x(14.8), y(5.1))
      ctx.lineTo(x(15.2), y(5.1))
      ctx.closePath()
      break
    case 'test':
      ctx.moveTo(x(22.1), y(1.8))
      ctx.lineTo(x(27.5), y(1.8))
      ctx.quadraticCurveTo(x(28.2), y(1.8), x(28.2), y(2.6))
      ctx.lineTo(x(28.2), y(11.2))
      ctx.lineTo(x(26.2), y(12.5))
      ctx.lineTo(x(22.0), y(12.5))
      ctx.lineTo(x(21.4), y(10.8))
      ctx.lineTo(x(21.4), y(3.0))
      ctx.quadraticCurveTo(x(21.4), y(1.8), x(22.1), y(1.8))
      ctx.closePath()
      break
    case 'infra':
      roundRect(ctx, x(0.9), y(13.8), s * 8.6, s * 4.9, s * 1.35)
      break
    case 'rest':
      ctx.ellipse(x(14.1), y(16.3), s * 4.25, s * 2.95, 0, 0, Math.PI * 2)
      break
    case 'delivery':
      ctx.moveTo(x(19.8), y(14.0))
      ctx.lineTo(x(27.4), y(14.0))
      ctx.quadraticCurveTo(x(28.0), y(14.0), x(28.0), y(14.7))
      ctx.lineTo(x(28.0), y(17.4))
      ctx.lineTo(x(25.9), y(18.8))
      ctx.lineTo(x(20.2), y(18.8))
      ctx.quadraticCurveTo(x(19.5), y(18.8), x(19.5), y(18.0))
      ctx.lineTo(x(19.5), y(14.8))
      ctx.quadraticCurveTo(x(19.5), y(14.0), x(19.8), y(14.0))
      ctx.closePath()
      break
  }
}

function fillRoomPlatform(
  ctx: CanvasRenderingContext2D,
  roomId: keyof typeof ROOM_ACCENT_COLORS,
  offsetX: number,
  offsetY: number,
  zoom: number,
  fill: string | CanvasGradient | CanvasPattern,
  stroke?: string,
): void {
  ctx.save()
  traceRoomPlatformPath(ctx, roomId, offsetX, offsetY, zoom)
  ctx.fillStyle = fill
  ctx.fill()
  if (stroke) {
    ctx.strokeStyle = stroke
    ctx.lineWidth = Math.max(1, Math.round(zoom * 1.35))
    ctx.stroke()
  }
  ctx.restore()
}

function renderCorridorGuidePaths(
  ctx: CanvasRenderingContext2D,
  offsetX: number,
  offsetY: number,
  zoom: number,
): void {
  const s = TILE_SIZE * zoom
  const x = (col: number) => offsetX + col * s
  const y = (row: number) => offsetY + row * s

  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  const paths: Array<Array<[number, number]>> = [
    [[6.7, 6.6], [7.7, 6.6], [7.7, 7.6]],
    [[14.4, 7.0], [15.2, 7.0], [15.2, 6.1]],
    [[21.5, 6.8], [22.3, 6.8], [22.3, 8.6]],
    [[4.8, 12.3], [7.6, 12.3], [7.6, 14.4]],
    [[10.8, 13.0], [12.2, 13.0]],
    [[16.0, 13.0], [18.4, 13.0]],
    [[18.8, 16.4], [20.2, 16.2]],
  ]

  for (const path of paths) {
    ctx.lineWidth = Math.max(2, s * 0.12)
    ctx.strokeStyle = 'rgba(126, 101, 76, 0.20)'
    ctx.beginPath()
    path.forEach(([col, row], index) => {
      if (index === 0) ctx.moveTo(x(col), y(row))
      else ctx.lineTo(x(col), y(row))
    })
    ctx.stroke()

    ctx.lineWidth = Math.max(1, s * 0.045)
    ctx.strokeStyle = 'rgba(255, 226, 168, 0.40)'
    ctx.stroke()
  }
  ctx.restore()
}

function renderSciFiHud(
  ctx: CanvasRenderingContext2D,
  offsetX: number,
  offsetY: number,
  zoom: number,
): void {
  const s = TILE_SIZE * zoom
  const x = offsetX - s * 0.8
  const y = offsetY - s * 0.82
  const px = Math.max(1, Math.round(zoom))

  ctx.save()
  ctx.fillStyle = 'rgba(4, 8, 15, 0.86)'
  roundRect(ctx, x, y, s * 6.4, s * 0.72, Math.max(3, zoom * 1.5))
  ctx.fill()
  ctx.strokeStyle = '#34465f'
  ctx.lineWidth = px
  ctx.stroke()
  ctx.fillStyle = '#fbbf24'
  ctx.font = `bold ${Math.max(9, Math.round(4.4 * zoom))}px sans-serif`
  ctx.textBaseline = 'middle'
  ctx.fillText('等级: 25', x + s * 0.45, y + s * 0.36)
  ctx.fillStyle = '#202b3a'
  ctx.fillRect(Math.round(x + s * 2.25), Math.round(y + s * 0.22), Math.round(s * 3.55), Math.round(s * 0.28))
  const grad = ctx.createLinearGradient(x + s * 2.25, y, x + s * 5.8, y)
  grad.addColorStop(0, '#ff7a1a')
  grad.addColorStop(1, '#ffdf6e')
  ctx.fillStyle = grad
  ctx.fillRect(Math.round(x + s * 2.25), Math.round(y + s * 0.22), Math.round(s * 1.72), Math.round(s * 0.28))
  ctx.fillStyle = '#e5edf8'
  ctx.fillText('1250/2500', x + s * 3.10, y + s * 0.36)

  ctx.fillStyle = 'rgba(4, 8, 15, 0.86)'
  roundRect(ctx, x, y + s * 0.92, s * 2.45, s * 0.55, Math.max(3, zoom * 1.5))
  ctx.fill()
  ctx.fillStyle = '#22f4d6'
  ctx.beginPath()
  ctx.arc(x + s * 0.38, y + s * 1.20, Math.max(2, s * 0.07), 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#e5edf8'
  ctx.fillText('活跃中 5/5', x + s * 0.62, y + s * 1.20)
  ctx.restore()
}

function renderReferenceBaseImage(
  ctx: CanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
  image: HTMLImageElement,
  theme?: OfficeTheme,
): { offsetX: number; offsetY: number; width: number; height: number; scale: number; scaleX: number; scaleY: number; sourceX: number; sourceY: number } {
  ctx.fillStyle = '#050914'
  ctx.fillRect(0, 0, canvasWidth, canvasHeight)

  const { offsetX, offsetY, width, height, sourceX, sourceY, sourceWidth, sourceHeight, sourceScale, sourceScaleX, sourceScaleY } = computeReferenceViewport(
    canvasWidth,
    canvasHeight,
    image.naturalWidth,
    image.naturalHeight,
    theme?.referenceViewportMode,
  )
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(image, sourceX, sourceY, sourceWidth, sourceHeight, offsetX, offsetY, width, height)
  return { offsetX, offsetY, width, height, scale: sourceScale, scaleX: sourceScaleX, scaleY: sourceScaleY, sourceX, sourceY }
}

function renderOpenClawReferenceSignage(
  ctx: CanvasRenderingContext2D,
  ref: { offsetX: number; offsetY: number; scale: number; scaleX?: number; scaleY?: number; sourceX: number; sourceY: number },
): void {
  const scaleX = ref.scaleX ?? ref.scale
  const scaleY = ref.scaleY ?? ref.scale
  const sx = (x: number) => ref.offsetX + (x - ref.sourceX) * scaleX
  const sy = (y: number) => ref.offsetY + (y - ref.sourceY) * scaleY
  const sw = (w: number) => w * scaleX
  const sh = (h: number) => h * scaleY

  ctx.save()
  ctx.imageSmoothingEnabled = false
  const drawPlaque = (x: number, y: number, w: number, h: number, text: string, fontPx: number) => {
    const px = sx(x)
    const py = sy(y)
    const pw = sw(w)
    const ph = sh(h)
    ctx.fillStyle = '#2b1a12'
    roundRect(ctx, px, py, pw, ph, Math.max(2, sw(3)))
    ctx.fill()
    ctx.strokeStyle = '#f18a23'
    ctx.lineWidth = Math.max(1, sw(2))
    roundRect(ctx, px + sw(3), py + sh(3), pw - sw(6), ph - sh(6), Math.max(2, sw(2)))
    ctx.stroke()
    ctx.fillStyle = '#ffb13b'
    ctx.shadowColor = 'rgba(255, 132, 20, 0.85)'
    ctx.shadowBlur = Math.max(4, sw(3))
    ctx.font = `bold ${Math.max(10, Math.round(sw(fontPx)))}px "Consolas", monospace`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(text, px + pw / 2, py + ph / 2 + sh(1))
  }

  drawPlaque(193, 15, 189, 52, 'AI Agents', 23)
  drawPlaque(545, 1001, 366, 62, 'AI Agents Room', 29)
  ctx.restore()
}

function traceReferencePolygon(
  ctx: CanvasRenderingContext2D,
  polygon: { points: Array<{ x: number; y: number }> },
  ref: { offsetX: number; offsetY: number; scale: number; scaleX?: number; scaleY?: number; sourceX: number; sourceY: number },
): void {
  const scaleX = ref.scaleX ?? ref.scale
  const scaleY = ref.scaleY ?? ref.scale
  polygon.points.forEach((point, index) => {
    const x = ref.offsetX + (point.x - ref.sourceX) * scaleX
    const y = ref.offsetY + (point.y - ref.sourceY) * scaleY
    if (index === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  })
}

function renderReferenceOccluderMasks(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  occluders: MapOccluder[],
  ref: { offsetX: number; offsetY: number; width: number; height: number; scale: number; scaleX?: number; scaleY?: number; sourceX: number; sourceY: number },
): void {
  if (occluders.length === 0) return
  const scaleX = ref.scaleX ?? ref.scale
  const scaleY = ref.scaleY ?? ref.scale
  ctx.save()
  ctx.beginPath()
  for (const occluder of occluders) {
    if (occluder.points.length < 3) continue
    traceReferencePolygon(ctx, occluder, ref)
    ctx.closePath()
  }
  ctx.clip()
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(
    image,
    ref.sourceX,
    ref.sourceY,
    ref.width / scaleX,
    ref.height / scaleY,
    ref.offsetX,
    ref.offsetY,
    ref.width,
    ref.height,
  )
  ctx.restore()
}

function renderInteractionOverlay(
  ctx: CanvasRenderingContext2D,
  ch: Character,
  x: number,
  y: number,
  zoom: number,
): void {
  if (!ch.activeInteraction) return
  const layout = getInteractionOverlayLayout(ch, x, y, zoom)
  const isPersistent = !Number.isFinite(ch.activeInteraction.duration)
  const progress = isPersistent
    ? (Math.sin(ch.activeInteraction.age * 2.4) + 1) / 2
    : Math.min(1, ch.activeInteraction.age / ch.activeInteraction.duration)
  const alpha = isPersistent
    ? 0.92
    : progress < 0.18 ? progress / 0.18 : progress > 0.82 ? (1 - progress) / 0.18 : 1
  ctx.save()
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha))
  ctx.lineWidth = Math.max(1, zoom * 0.6)
  const w = layout.width
  const h = layout.height
  const ox = layout.x
  const oy = layout.y
  switch (ch.activeInteraction.kind) {
    case 'case-card':
      ctx.fillStyle = '#f8fafc'
      ctx.strokeStyle = '#38bdf8'
      ctx.fillRect(ox, oy, w, h)
      ctx.strokeRect(ox, oy, w, h)
      ctx.fillStyle = '#0ea5e9'
      ctx.fillRect(ox, oy, w, Math.max(3, 2 * zoom))
      ctx.fillStyle = '#ffffff'
      ctx.font = `bold ${Math.max(6, Math.round(4 * zoom))}px sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText('+', ox + w * 0.18, oy + Math.max(2, zoom))
      ctx.strokeStyle = '#64748b'
      ctx.beginPath()
      ctx.moveTo(ox + 5 * zoom, oy + 5 * zoom)
      ctx.lineTo(ox + w - 3 * zoom, oy + 5 * zoom)
      ctx.moveTo(ox + 5 * zoom, oy + 7 * zoom)
      ctx.lineTo(ox + w - 5 * zoom, oy + 7 * zoom)
      ctx.stroke()
      ctx.fillStyle = '#dbeafe'
      ctx.fillRect(ox + w * 0.18, oy + h * 0.52, w * 0.28, Math.max(2, h * 0.18))
      ctx.strokeStyle = '#2563eb'
      ctx.beginPath()
      ctx.arc(ox + w * 0.78, oy + h * 0.64, Math.max(2, 2.2 * zoom), 0, Math.PI * 2)
      ctx.moveTo(ox + w * 0.78 - 2 * zoom, oy + h * 0.64)
      ctx.lineTo(ox + w * 0.78 + 2 * zoom, oy + h * 0.64)
      ctx.moveTo(ox + w * 0.78, oy + h * 0.64 - 2 * zoom)
      ctx.lineTo(ox + w * 0.78, oy + h * 0.64 + 2 * zoom)
      ctx.stroke()
      ctx.strokeStyle = '#22c55e'
      ctx.beginPath()
      ctx.moveTo(ox + 4 * zoom, oy + h - 5 * zoom)
      ctx.lineTo(ox + 6 * zoom, oy + h - 3 * zoom)
      ctx.lineTo(ox + 10 * zoom, oy + h - 8 * zoom)
      ctx.stroke()
      break
    case 'task-cards':
      ctx.fillStyle = '#e0f2fe'
      ctx.strokeStyle = '#22d3ee'
      for (let i = 0; i < 3; i += 1) {
        ctx.fillRect(ox + i * 3 * zoom, oy + i * 2 * zoom, w * 0.72, h * 0.72)
        ctx.strokeRect(ox + i * 3 * zoom, oy + i * 2 * zoom, w * 0.72, h * 0.72)
      }
      break
    case 'scan-screen':
      ctx.fillStyle = 'rgba(6, 32, 45, 0.92)'
      ctx.strokeStyle = '#2dd4bf'
      roundRect(ctx, ox, oy, w, h, Math.max(2, 1.4 * zoom))
      ctx.fill()
      ctx.stroke()
      ctx.strokeStyle = '#67e8f9'
      ctx.beginPath()
      ctx.arc(ox + 4.6 * zoom, oy + 4.7 * zoom, Math.max(2, 1.9 * zoom), 0, Math.PI * 2)
      ctx.moveTo(ox + 6.1 * zoom, oy + 6.2 * zoom)
      ctx.lineTo(ox + 8.8 * zoom, oy + 8.8 * zoom)
      ctx.moveTo(ox + 10 * zoom, oy + 4 * zoom)
      ctx.lineTo(ox + w - 3 * zoom, oy + 4 * zoom)
      ctx.moveTo(ox + 10 * zoom, oy + 7 * zoom)
      ctx.lineTo(ox + w - 5 * zoom, oy + 7 * zoom)
      ctx.stroke()
      ctx.fillStyle = 'rgba(45, 212, 191, 0.34)'
      ctx.fillRect(ox + 2 * zoom, oy + 2 * zoom + (h - 4 * zoom) * progress, w - 4 * zoom, Math.max(1, zoom))
      break
    case 'tool-progress':
      ctx.fillStyle = '#172554'
      ctx.strokeStyle = '#60a5fa'
      roundRect(ctx, ox, oy, w, h, Math.max(2, 1.4 * zoom))
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = '#60a5fa'
      ctx.fillRect(ox + 3 * zoom, oy + h - 4 * zoom, (w - 6 * zoom) * progress, Math.max(1, 1.6 * zoom))
      ctx.strokeStyle = '#bfdbfe'
      ctx.beginPath()
      ctx.moveTo(ox + 4 * zoom, oy + h - 6 * zoom)
      ctx.lineTo(ox + 8 * zoom, oy + h - 10 * zoom)
      ctx.moveTo(ox + 7.1 * zoom, oy + h - 10.8 * zoom)
      ctx.lineTo(ox + 10.6 * zoom, oy + h - 10.8 * zoom)
      ctx.moveTo(ox + 11 * zoom, oy + 4 * zoom)
      ctx.lineTo(ox + w - 4 * zoom, oy + 4 * zoom)
      ctx.moveTo(ox + 12 * zoom, oy + 7 * zoom)
      ctx.lineTo(ox + w - 6 * zoom, oy + 7 * zoom)
      ctx.stroke()
      break
    case 'checklist':
      ctx.fillStyle = '#f8fafc'
      ctx.strokeStyle = '#a78bfa'
      ctx.fillRect(ox, oy, w, h * 1.2)
      ctx.strokeRect(ox, oy, w, h * 1.2)
      ctx.strokeStyle = '#22c55e'
      for (let i = 0; i < Math.max(1, Math.floor(progress * 3)); i += 1) {
        const cy = oy + (2 + i * 2) * zoom
        ctx.fillStyle = '#22c55e'
        ctx.font = `bold ${Math.max(6, Math.round(4 * zoom))}px sans-serif`
        ctx.textAlign = 'left'
        ctx.textBaseline = 'middle'
        ctx.fillText('✓', ox + 1.5 * zoom, cy)
        ctx.beginPath()
        ctx.moveTo(ox + 6 * zoom, cy)
        ctx.lineTo(ox + w - 3 * zoom, cy)
        ctx.stroke()
      }
      break
    case 'report-folder':
      ctx.fillStyle = '#fde68a'
      ctx.strokeStyle = '#f59e0b'
      ctx.fillRect(ox, oy + 2 * zoom, w * 1.2, h)
      ctx.strokeRect(ox, oy + 2 * zoom, w * 1.2, h)
      ctx.fillRect(ox, oy, w * 0.5, 3 * zoom)
      break
    case 'device-waveform':
      ctx.strokeStyle = '#ef4444'
      ctx.beginPath()
      for (let i = 0; i < 8; i += 1) {
        const px = ox + i * 2 * zoom
        const py = oy + h / 2 + Math.sin(i + progress * Math.PI * 4) * 2 * zoom
        if (i === 0) ctx.moveTo(px, py)
        else ctx.lineTo(px, py)
      }
      ctx.stroke()
      break
  }
  ctx.restore()
}

function getInteractionOverlayLayout(
  ch: Character,
  anchorX: number,
  anchorY: number,
  zoom: number,
): { x: number; y: number; width: number; height: number; anchor: 'upper-right' | 'upper-left' | 'tablet' } {
  const side = ch.dir === Direction.LEFT ? -1 : 1
  const baseW = Math.max(22, 14 * zoom)
  const baseH = Math.max(16, 10 * zoom)
  const isTabletOverlay = ch.activeInteraction?.kind === 'scan-screen' || ch.activeInteraction?.kind === 'tool-progress'
  const anchor: 'upper-right' | 'upper-left' | 'tablet' = isTabletOverlay
    ? 'tablet'
    : side < 0
      ? 'upper-left'
      : 'upper-right'
  const width = ch.activeInteraction?.kind === 'scan-screen' || ch.activeInteraction?.kind === 'tool-progress'
    ? Math.max(26, 18 * zoom)
    : baseW
  const height = ch.activeInteraction?.kind === 'checklist'
    ? baseH * 1.2
    : ch.activeInteraction?.kind === 'scan-screen' || ch.activeInteraction?.kind === 'tool-progress'
      ? Math.max(18, 12 * zoom)
      : baseH
  const x = anchor === 'upper-left'
    ? anchorX - width - 2 * zoom
    : anchorX + 2 * zoom
  const y = anchor === 'tablet'
    ? anchorY - height * 0.48
    : anchorY - height * 0.62
  if (isTabletOverlay) {
    return { x, y, width, height, anchor: 'tablet' }
  }
  return { x, y, width, height, anchor }
}

function renderNavigationDebugOverlay(
  ctx: CanvasRenderingContext2D,
  ref: { offsetX: number; offsetY: number; scale: number; scaleX?: number; scaleY?: number; sourceX: number; sourceY: number },
  characters: Character[],
  officeTheme?: OfficeTheme,
): void {
  const graph = officeTheme?.navigationGraph
  const mapDefinition = officeTheme?.mapDefinition
  if (!graph && !mapDefinition) return
  const scaleX = ref.scaleX ?? ref.scale
  const scaleY = ref.scaleY ?? ref.scale
  const sx = (x: number) => ref.offsetX + (x - ref.sourceX) * scaleX
  const sy = (y: number) => ref.offsetY + (y - ref.sourceY) * scaleY

  ctx.save()
  const uiScale = Math.min(scaleX, scaleY)
  ctx.lineWidth = Math.max(1, 2 * uiScale)
  ctx.fillStyle = 'rgba(8, 13, 24, 0.72)'
  if (mapDefinition) {
    const drawMapRouteNodes = false
    for (const polygon of mapDefinition.walkablePolygons) {
      if (polygon.points.length < 3) continue
      ctx.fillStyle = 'rgba(34, 197, 94, 0.18)'
      ctx.strokeStyle = 'rgba(34, 197, 94, 0.72)'
      ctx.lineWidth = Math.max(1, uiScale)
      ctx.beginPath()
      polygon.points.forEach((point, index) => {
        if (index === 0) ctx.moveTo(sx(point.x), sy(point.y))
        else ctx.lineTo(sx(point.x), sy(point.y))
      })
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
    }
    for (const polygon of mapDefinition.collisionPolygons) {
      if (polygon.points.length < 3) continue
      ctx.fillStyle = 'rgba(248, 113, 113, 0.14)'
      ctx.strokeStyle = 'rgba(248, 113, 113, 0.62)'
      ctx.lineWidth = Math.max(1, uiScale)
      ctx.beginPath()
      polygon.points.forEach((point, index) => {
        if (index === 0) ctx.moveTo(sx(point.x), sy(point.y))
        else ctx.lineTo(sx(point.x), sy(point.y))
      })
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
    }
    for (const occluder of mapDefinition.occluders) {
      if (occluder.points.length < 3) continue
      ctx.fillStyle = 'rgba(251, 191, 36, 0.12)'
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.72)'
      ctx.lineWidth = Math.max(1, uiScale)
      ctx.beginPath()
      occluder.points.forEach((point, index) => {
        if (index === 0) ctx.moveTo(sx(point.x), sy(point.y))
        else ctx.lineTo(sx(point.x), sy(point.y))
      })
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
    }
    if (drawMapRouteNodes) {
      const waypointById = new Map(mapDefinition.waypoints.map((node) => [node.id, node]))
      for (const edge of mapDefinition.edges) {
        const from = waypointById.get(edge.from)
        const to = waypointById.get(edge.to)
        if (!from || !to) continue
        ctx.strokeStyle = 'rgba(34, 211, 238, 0.82)'
        ctx.lineWidth = Math.max(1, 2.5 * uiScale)
        ctx.beginPath()
        ctx.moveTo(sx(from.x), sy(from.y))
        ctx.lineTo(sx(to.x), sy(to.y))
        ctx.stroke()
      }
      for (const node of mapDefinition.waypoints) {
        ctx.fillStyle = '#38bdf8'
        ctx.beginPath()
        ctx.arc(sx(node.x), sy(node.y), Math.max(3, 5 * uiScale), 0, Math.PI * 2)
        ctx.fill()
        ctx.strokeStyle = 'rgba(0,0,0,0.75)'
        ctx.lineWidth = 1
        ctx.stroke()
      }
      for (const dock of Object.values(mapDefinition.roleDocks)) {
        ctx.fillStyle = '#22c55e'
        ctx.beginPath()
        ctx.arc(sx(dock.x), sy(dock.y), Math.max(4, 6 * uiScale), 0, Math.PI * 2)
        ctx.fill()
        ctx.strokeStyle = 'rgba(0,0,0,0.75)'
        ctx.lineWidth = 1
        ctx.stroke()
        ctx.fillStyle = 'rgba(0,0,0,0.72)'
        ctx.font = `${Math.max(8, Math.round(10 * uiScale))}px sans-serif`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'top'
        ctx.fillText('停靠', sx(dock.x), sy(dock.y) + 7 * uiScale)
      }
    }
  } else if (graph) {
    for (const [from, to] of getNavigationDebugEdges(graph)) {
      const isMainLoop = from.kind === 'main-path' && to.kind === 'main-path'
      ctx.strokeStyle = isMainLoop ? 'rgba(34, 211, 238, 0.82)' : 'rgba(251, 191, 36, 0.86)'
      ctx.lineWidth = Math.max(1, (isMainLoop ? 2.5 : 2) * uiScale)
      ctx.beginPath()
      ctx.moveTo(sx(from.x), sy(from.y))
      ctx.lineTo(sx(to.x), sy(to.y))
      ctx.stroke()
    }

    for (const node of getNavigationNodes(graph)) {
      const color =
        node.kind === 'safe-dock' ? '#22c55e' :
        node.kind === 'door-inside' ? '#f59e0b' :
        node.kind === 'door-outside' ? '#f97316' :
        '#38bdf8'
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.arc(sx(node.x), sy(node.y), Math.max(3, 5 * uiScale), 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = 'rgba(0,0,0,0.75)'
      ctx.lineWidth = 1
      ctx.stroke()
      if (node.kind !== 'main-path') {
        ctx.fillStyle = 'rgba(0,0,0,0.72)'
        ctx.font = `${Math.max(8, Math.round(10 * uiScale))}px sans-serif`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'top'
        ctx.fillText(node.kind === 'safe-dock' ? '停靠' : node.kind === 'door-inside' ? '门内' : '门外', sx(node.x), sy(node.y) + 7 * uiScale)
      }
    }
  }

  for (const ch of characters) {
    if (ch.isCat || ch.isLobster || ch.matrixEffect === 'despawn') continue
    const currentPath = ch.mapPath ?? ch.navigationPath
    if (mapDefinition && currentPath && currentPath.length > 0) {
      ctx.strokeStyle = 'rgba(236, 72, 153, 0.88)'
      ctx.lineWidth = Math.max(1, 2 * uiScale)
      ctx.setLineDash([Math.max(4, 6 * uiScale), Math.max(3, 4 * uiScale)])
      ctx.beginPath()
      ctx.moveTo(sx(ch.x), sy(ch.y))
      for (const point of currentPath) ctx.lineTo(sx(point.x), sy(point.y))
      ctx.stroke()
      ctx.setLineDash([])

      const nextPoint = currentPath[0]
      ctx.fillStyle = 'rgba(236, 72, 153, 0.88)'
      ctx.beginPath()
      ctx.arc(sx(nextPoint.x), sy(nextPoint.y), Math.max(4, 6 * uiScale), 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = 'rgba(0,0,0,0.78)'
      ctx.lineWidth = 1
      ctx.stroke()
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'
    ctx.fillStyle = 'rgba(255,255,255,0.95)'
    ctx.lineWidth = Math.max(1, 1.5 * uiScale)
    ctx.beginPath()
    ctx.arc(sx(ch.x), sy(ch.y), Math.max(2, 3 * uiScale), 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    const safeRadius = mapDefinition?.agentSafeRadiusPx ?? graph?.agentSafeRadiusPx ?? 0
    if (safeRadius > 0) {
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.55)'
      ctx.beginPath()
      ctx.ellipse(sx(ch.x), sy(ch.y), safeRadius * scaleX, safeRadius * scaleY, 0, 0, Math.PI * 2)
      ctx.stroke()
    }
  }
  ctx.restore()
}

function renderReferenceCharacterCleanPlates(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  ref: { offsetX: number; offsetY: number; scale: number; sourceX: number; sourceY: number },
): void {
  const sx = (x: number) => ref.offsetX + (x - ref.sourceX) * ref.scale
  const sy = (y: number) => ref.offsetY + (y - ref.sourceY) * ref.scale
  const sw = (w: number) => w * ref.scale
  const sh = (h: number) => h * ref.scale
  const patches = [
    { x: 221, y: 206, w: 54, h: 92, fill: '#2a2523', stripe: '#6b4b33' },
    { x: 488, y: 348, w: 58, h: 98, fill: '#17313a', stripe: '#22505b' },
    { x: 856, y: 362, w: 62, h: 94, fill: '#3a2418', stripe: '#6c3a1d' },
    { x: 225, y: 468, w: 58, h: 82, fill: '#242326', stripe: '#5b4331' },
    { x: 238, y: 786, w: 58, h: 82, fill: '#0b2333', stripe: '#17445a' },
    { x: 1270, y: 796, w: 56, h: 78, fill: '#20291f', stripe: '#3f5235' },
  ]

  ctx.save()
  for (const patch of patches) {
    const x = sx(patch.x)
    const y = sy(patch.y)
    const w = sw(patch.w)
    const h = sh(patch.h)
    const sampleY = Math.min(image.naturalHeight - patch.h - 1, patch.y + patch.h + 8)
    ctx.drawImage(image, patch.x, sampleY, patch.w, patch.h, Math.round(x), Math.round(y), Math.round(w), Math.round(h))
    ctx.globalAlpha = 0.16
    ctx.fillStyle = patch.fill
    ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h))
    ctx.globalAlpha = 1
  }
  ctx.restore()
}

function renderWallHangingDecor(
  ctx: CanvasRenderingContext2D,
  offsetX: number, offsetY: number, zoom: number,
): void {
  const tileW = TILE_SIZE * zoom
  const x = offsetX + 1.2 * tileW
  const y = offsetY + 0.12 * tileW
  const w = 5.6 * tileW
  const h = 0.76 * tileW
  const px = Math.max(1, Math.round(zoom))

  ctx.save()
  ctx.fillStyle = '#8f4b34'
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h))
  ctx.fillStyle = '#f3d2a6'
  ctx.fillRect(Math.round(x + 2 * zoom), Math.round(y + 2 * zoom), Math.round(w - 4 * zoom), Math.round(h - 4 * zoom))
  ctx.fillStyle = '#75a55d'
  ctx.fillRect(Math.round(x + 7 * zoom), Math.round(y + 6 * zoom), Math.round(w * 0.28), Math.round(h * 0.42))
  ctx.fillStyle = '#4fb9b4'
  ctx.fillRect(Math.round(x + w * 0.42), Math.round(y + 5 * zoom), Math.round(w * 0.18), Math.round(h * 0.52))
  ctx.fillStyle = '#e46e4d'
  ctx.fillRect(Math.round(x + w * 0.66), Math.round(y + 8 * zoom), Math.round(w * 0.22), Math.round(h * 0.36))
  ctx.strokeStyle = '#6e3b2c'
  ctx.lineWidth = px
  ctx.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w), Math.round(h))
  ctx.fillStyle = '#7c4a35'
  ctx.fillRect(Math.round(x + w * 0.10), Math.round(y + h - 5 * zoom), Math.round(w * 0.78), Math.max(2, Math.round(zoom * 1.4)))
  ctx.fillStyle = '#f0a85b'
  for (let i = 0; i < 3; i++) {
    ctx.fillRect(Math.round(x + w * (0.18 + i * 0.24)), Math.round(y + h - 9 * zoom), Math.max(2, px * 2), Math.max(2, px * 2))
  }
  ctx.restore()
}

/** Render photograph on the upper build/test wall, away from research shelves. */
function renderPhotograph(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  offsetX: number, offsetY: number, zoom: number,
): void {
  const tileW = TILE_SIZE * zoom
  const margin = 1 * zoom  // 1px border
  const baseW = 3 * tileW - margin * 2
  const baseH = tileW * 0.86 - margin * 2
  const scale = 1
  const areaW = baseW * scale
  const areaH = baseH * scale
  // Anchor bottom edge: shift areaY up by the extra height
  const baseY = offsetY + tileW * 0.1 + margin
  const areaY = baseY + baseH - areaH
  // Center horizontally relative to original area
  const baseX = offsetX + 14.1 * tileW + margin
  const areaX = baseX - (areaW - baseW) / 2
  // Fit image preserving aspect ratio
  const imgAspect = img.width / img.height
  const areaAspect = areaW / areaH
  let drawW: number, drawH: number, drawX: number, drawY: number
  if (imgAspect > areaAspect) {
    drawW = areaW
    drawH = areaW / imgAspect
    drawX = areaX
    drawY = areaY + (areaH - drawH) / 2
  } else {
    drawH = areaH
    drawW = areaH * imgAspect
    drawX = areaX + (areaW - drawW) / 2
    drawY = areaY
  }
  ctx.drawImage(img, Math.round(drawX), Math.round(drawY), Math.round(drawW), Math.round(drawH))
}

// ── Render functions ────────────────────────────────────────────

function renderRoomOperationsOverlay(
  ctx: CanvasRenderingContext2D,
  characters: Character[],
  offsetX: number,
  offsetY: number,
  zoom: number,
  officeTheme?: OfficeTheme,
): void {
  const tileW = TILE_SIZE * zoom
  const rooms = officeTheme?.rooms ?? ROOM_DEFINITIONS
  const occupancy = getRoomOccupancy(characters, rooms)
  const drawnBounds = new Set<string>()

  ctx.save()
  ctx.textBaseline = 'middle'
  ctx.font = `bold ${Math.max(8, Math.round(4 * zoom))}px sans-serif`

  for (const room of Object.values(rooms)) {
    const accent = ROOM_ACCENT_COLORS[room.id]
    const boundsKey = `${room.bounds.col},${room.bounds.row},${room.bounds.w},${room.bounds.h}`
    const x = offsetX + room.bounds.col * tileW
    const y = offsetY + room.bounds.row * tileW
    const w = room.bounds.w * tileW
    const h = room.bounds.h * tileW

    if (!drawnBounds.has(boundsKey)) {
      drawnBounds.add(boundsKey)
      ctx.fillStyle = 'rgba(4, 8, 14, 0.04)'
      ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h))
    }

    const badgeX = x + Math.max(2, 2 * zoom)
    const badgeY = y + Math.max(3, 3 * zoom)
    const badgeW = Math.max(34, room.name.length * 5 * zoom)
    const badgeH = Math.max(10, 5.5 * zoom)
    ctx.fillStyle = 'rgba(12, 15, 22, 0.66)'
    ctx.fillRect(Math.round(badgeX), Math.round(badgeY), Math.round(badgeW), Math.round(badgeH))
    ctx.fillStyle = accent
    ctx.globalAlpha = 0.72
    ctx.fillRect(Math.round(badgeX), Math.round(badgeY + badgeH - Math.max(1, zoom)), Math.round(badgeW), Math.max(1, Math.round(zoom)))
    ctx.globalAlpha = 1
    ctx.fillStyle = '#f8fbff'
    ctx.fillText(`${room.name} ${occupancy[room.id]}`, Math.round(badgeX + 2 * zoom), Math.round(badgeY + badgeH / 2))

    const load = Math.min(1, occupancy[room.id] / Math.max(1, room.workPoints.length))
    const loadW = Math.max(4, Math.round((badgeW - 4 * zoom) * load))
    ctx.fillStyle = accent
    ctx.globalAlpha = 0.32
    ctx.fillRect(Math.round(badgeX + 2 * zoom), Math.round(badgeY + badgeH + 1 * zoom), loadW, Math.max(1, Math.round(zoom)))
    ctx.globalAlpha = 1

    for (const point of room.workPoints) {
      const px = offsetX + (point.col + 0.5) * tileW
      const py = offsetY + (point.row + 0.5) * tileW
      const r = Math.max(2, 1.6 * zoom)
      ctx.fillStyle = accent
      ctx.globalAlpha = 0.22
      ctx.beginPath()
      ctx.arc(px, py, r * 2.5, 0, Math.PI * 2)
      ctx.fill()
      ctx.globalAlpha = 0.78
      ctx.fillRect(Math.round(px - r), Math.round(py - r), Math.round(r * 2), Math.round(r * 2))
      ctx.globalAlpha = 1
    }
  }

  ctx.restore()
}

function renderPixelRoomLighting(
  ctx: CanvasRenderingContext2D,
  offsetX: number,
  offsetY: number,
  zoom: number,
): void {
  const s = TILE_SIZE * zoom
  ctx.save()
  for (const room of Object.values(ROOM_DEFINITIONS)) {
    const accent = ROOM_ACCENT_COLORS[room.id]
    const x = offsetX + room.bounds.col * s
    const y = offsetY + room.bounds.row * s
    const w = room.bounds.w * s
    const h = room.bounds.h * s
    const grad = ctx.createRadialGradient(x + w * 0.52, y + h * 0.42, 0, x + w * 0.52, y + h * 0.42, Math.max(w, h) * 0.72)
    grad.addColorStop(0, `${accent}10`)
    grad.addColorStop(0.5, `${accent}06`)
    grad.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = grad
    ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h))

    if (room.id === 'rest' || room.id === 'meeting') continue

    ctx.strokeStyle = accent
    ctx.globalAlpha = 0.09
    ctx.lineWidth = Math.max(1, Math.round(zoom))
    ctx.setLineDash([Math.max(3, 1.5 * zoom), Math.max(5, 2.2 * zoom)])
    ctx.strokeRect(
      Math.round(x + s * 0.42) + 0.5,
      Math.round(y + s * 0.42) + 0.5,
      Math.round(w - s * 0.84),
      Math.round(h - s * 0.84),
    )
    ctx.setLineDash([])
    ctx.globalAlpha = 1
  }
  ctx.restore()
}

function drawPixelConsole(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  accent: string,
  zoom: number,
): void {
  ctx.fillStyle = '#765033'
  roundRect(ctx, x, y, w, h, Math.max(2, 2 * zoom))
  ctx.fill()
  ctx.fillStyle = '#a87947'
  ctx.fillRect(Math.round(x + w * 0.10), Math.round(y - h * 0.20), Math.round(w * 0.80), Math.round(h * 0.38))
  ctx.fillStyle = '#7dd3fc'
  ctx.fillRect(Math.round(x + w * 0.36), Math.round(y - h * 0.14), Math.round(w * 0.26), Math.round(h * 0.20))
  ctx.fillStyle = accent
  ctx.globalAlpha = 0.75
  ctx.fillRect(Math.round(x + w * 0.72), Math.round(y + h * 0.18), Math.max(2, Math.round(zoom * 1.6)), Math.max(2, Math.round(zoom * 1.6)))
  ctx.globalAlpha = 1
}

function drawPixelRack(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  accent: string,
  zoom: number,
): void {
  ctx.fillStyle = '#172033'
  roundRect(ctx, x, y, w, h, Math.max(2, 1.8 * zoom))
  ctx.fill()
  ctx.strokeStyle = '#46556f'
  ctx.lineWidth = Math.max(1, Math.round(zoom))
  ctx.stroke()
  for (let i = 0; i < 6; i++) {
    const yy = y + h * (0.12 + i * 0.14)
    ctx.fillStyle = '#26364f'
    ctx.fillRect(Math.round(x + w * 0.15), Math.round(yy), Math.round(w * 0.70), Math.max(2, Math.round(zoom * 1.4)))
    ctx.fillStyle = i % 2 === 0 ? '#22d3ee' : accent
    ctx.fillRect(Math.round(x + w * 0.20), Math.round(yy), Math.max(2, Math.round(zoom * 1.2)), Math.max(2, Math.round(zoom * 1.2)))
  }
}

function drawPixelCapsule(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  accent: string,
  zoom: number,
): void {
  const grad = ctx.createLinearGradient(x, y, x, y + h)
  grad.addColorStop(0, 'rgba(235, 255, 250, 0.34)')
  grad.addColorStop(1, 'rgba(67, 205, 190, 0.10)')
  ctx.fillStyle = grad
  roundRect(ctx, x, y, w, h, w * 0.5)
  ctx.fill()
  ctx.strokeStyle = accent
  ctx.globalAlpha = 0.74
  ctx.lineWidth = Math.max(1, Math.round(zoom))
  ctx.stroke()
  ctx.globalAlpha = 1
  ctx.fillStyle = '#d7f7ee'
  ctx.fillRect(Math.round(x + w * 0.40), Math.round(y + h * 0.12), Math.round(w * 0.20), Math.round(h * 0.08))
}

function drawPixelCrates(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  count: number,
  zoom: number,
): void {
  for (let i = 0; i < count; i++) {
    const cx = x + (i % 2) * size * 0.75
    const cy = y - Math.floor(i / 2) * size * 0.55
    ctx.fillStyle = '#b77a43'
    ctx.fillRect(Math.round(cx), Math.round(cy), Math.round(size), Math.round(size * 0.56))
    ctx.strokeStyle = '#704628'
    ctx.lineWidth = Math.max(1, Math.round(zoom))
    ctx.strokeRect(Math.round(cx) + 0.5, Math.round(cy) + 0.5, Math.round(size), Math.round(size * 0.56))
    ctx.fillStyle = 'rgba(255, 231, 170, 0.28)'
    ctx.fillRect(Math.round(cx + size * 0.12), Math.round(cy + size * 0.10), Math.round(size * 0.76), Math.max(1, Math.round(zoom)))
  }
}

function drawPixelShelf(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  zoom: number,
): void {
  ctx.fillStyle = '#8f4b34'
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h))
  ctx.fillStyle = '#f0c48a'
  ctx.fillRect(Math.round(x + w * 0.08), Math.round(y + h * 0.10), Math.round(w * 0.84), Math.max(2, Math.round(zoom * 1.4)))
  ctx.fillRect(Math.round(x + w * 0.08), Math.round(y + h * 0.50), Math.round(w * 0.84), Math.max(2, Math.round(zoom * 1.4)))
  const colors = ['#ef4444', '#22c55e', '#38bdf8', '#f59e0b', '#a855f7']
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = colors[i % colors.length]
    ctx.fillRect(
      Math.round(x + w * (0.13 + (i % 4) * 0.18)),
      Math.round(y + h * (i < 4 ? 0.18 : 0.58)),
      Math.round(w * 0.10),
      Math.round(h * 0.24),
    )
  }
  ctx.strokeStyle = '#623828'
  ctx.lineWidth = Math.max(1, Math.round(zoom))
  ctx.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w), Math.round(h))
}

function drawPixelPlant(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  zoom: number,
): void {
  ctx.fillStyle = '#8b5a38'
  ctx.fillRect(Math.round(x + size * 0.28), Math.round(y + size * 0.58), Math.round(size * 0.44), Math.round(size * 0.36))
  ctx.fillStyle = '#2f7d46'
  ctx.fillRect(Math.round(x + size * 0.18), Math.round(y + size * 0.30), Math.round(size * 0.26), Math.round(size * 0.24))
  ctx.fillRect(Math.round(x + size * 0.48), Math.round(y + size * 0.22), Math.round(size * 0.28), Math.round(size * 0.30))
  ctx.fillRect(Math.round(x + size * 0.36), Math.round(y + size * 0.08), Math.round(size * 0.24), Math.round(size * 0.28))
  ctx.fillStyle = 'rgba(255,255,255,0.20)'
  ctx.fillRect(Math.round(x + size * 0.34), Math.round(y + size * 0.62), Math.max(1, Math.round(zoom)), Math.round(size * 0.18))
}

function drawPixelPoster(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  accent: string,
  zoom: number,
): void {
  ctx.fillStyle = '#f7e7c5'
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h))
  ctx.fillStyle = accent
  ctx.fillRect(Math.round(x + w * 0.12), Math.round(y + h * 0.18), Math.round(w * 0.22), Math.max(2, Math.round(zoom * 1.4)))
  ctx.fillStyle = '#60a5fa'
  ctx.fillRect(Math.round(x + w * 0.48), Math.round(y + h * 0.22), Math.round(w * 0.30), Math.max(2, Math.round(zoom * 1.4)))
  ctx.fillStyle = '#ef4444'
  ctx.fillRect(Math.round(x + w * 0.22), Math.round(y + h * 0.56), Math.round(w * 0.18), Math.max(2, Math.round(zoom * 1.4)))
  ctx.strokeStyle = '#92735a'
  ctx.lineWidth = Math.max(1, Math.round(zoom))
  ctx.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w), Math.round(h))
}

function drawPixelToy(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  color: string,
  zoom: number,
): void {
  ctx.fillStyle = 'rgba(0,0,0,0.20)'
  ctx.beginPath()
  ctx.ellipse(x + size * 0.5, y + size * 0.92, size * 0.34, size * 0.10, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = color
  roundRect(ctx, x + size * 0.20, y + size * 0.28, size * 0.60, size * 0.52, Math.max(2, size * 0.12))
  ctx.fill()
  ctx.fillRect(Math.round(x + size * 0.12), Math.round(y + size * 0.42), Math.round(size * 0.16), Math.round(size * 0.28))
  ctx.fillRect(Math.round(x + size * 0.72), Math.round(y + size * 0.42), Math.round(size * 0.16), Math.round(size * 0.28))
  ctx.fillStyle = '#fff7ed'
  ctx.fillRect(Math.round(x + size * 0.36), Math.round(y + size * 0.42), Math.max(2, Math.round(zoom * 1.5)), Math.max(2, Math.round(zoom * 1.5)))
  ctx.fillRect(Math.round(x + size * 0.54), Math.round(y + size * 0.42), Math.max(2, Math.round(zoom * 1.5)), Math.max(2, Math.round(zoom * 1.5)))
}

function drawPixelSleepBubble(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  zoom: number,
): void {
  const w = Math.max(12, 5 * zoom)
  const h = Math.max(11, 4.5 * zoom)
  ctx.fillStyle = '#ffffff'
  roundRect(ctx, x, y, w, h, Math.max(3, 1.6 * zoom))
  ctx.fill()
  ctx.fillStyle = '#1e9bb7'
  ctx.font = `bold ${Math.max(9, Math.round(4 * zoom))}px sans-serif`
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'center'
  ctx.fillText('Z', x + w / 2, y + h / 2 + zoom * 0.2)
  ctx.textAlign = 'start'
}

function drawPixelMat(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  zoom: number,
): void {
  ctx.fillStyle = color
  ctx.globalAlpha = 0.24
  roundRect(ctx, x, y, w, h, Math.max(3, zoom * 2))
  ctx.fill()
  ctx.globalAlpha = 0.34
  ctx.strokeStyle = color
  ctx.lineWidth = Math.max(1, Math.round(zoom))
  ctx.stroke()
  ctx.globalAlpha = 1
}

function drawPixelSideCabinet(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  zoom: number,
): void {
  ctx.fillStyle = '#8b5a38'
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h))
  ctx.fillStyle = '#d6a35d'
  ctx.fillRect(Math.round(x + w * 0.12), Math.round(y + h * 0.16), Math.round(w * 0.76), Math.max(2, Math.round(zoom * 1.4)))
  ctx.fillRect(Math.round(x + w * 0.12), Math.round(y + h * 0.52), Math.round(w * 0.76), Math.max(2, Math.round(zoom * 1.4)))
  ctx.fillStyle = '#563622'
  ctx.fillRect(Math.round(x + w * 0.46), Math.round(y + h * 0.28), Math.max(2, Math.round(zoom * 1.3)), Math.max(2, Math.round(zoom * 1.3)))
}

function drawPixelRouteBoard(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  accent: string,
  zoom: number,
): void {
  ctx.fillStyle = '#2f3b2f'
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h))
  ctx.fillStyle = '#e9d8a6'
  ctx.fillRect(Math.round(x + w * 0.10), Math.round(y + h * 0.18), Math.round(w * 0.32), Math.max(2, Math.round(zoom * 1.3)))
  ctx.fillStyle = accent
  ctx.fillRect(Math.round(x + w * 0.58), Math.round(y + h * 0.20), Math.round(w * 0.22), Math.max(2, Math.round(zoom * 1.3)))
  ctx.strokeStyle = '#f59e0b'
  ctx.lineWidth = Math.max(1, Math.round(zoom))
  ctx.beginPath()
  ctx.moveTo(x + w * 0.16, y + h * 0.70)
  ctx.lineTo(x + w * 0.46, y + h * 0.46)
  ctx.lineTo(x + w * 0.78, y + h * 0.66)
  ctx.stroke()
}

function drawPixelToolPegboard(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  zoom: number,
): void {
  ctx.fillStyle = '#8a5a44'
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h))
  ctx.fillStyle = '#d9a066'
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 5; col++) {
      ctx.fillRect(Math.round(x + w * (0.14 + col * 0.16)), Math.round(y + h * (0.18 + row * 0.24)), Math.max(1, Math.round(zoom)), Math.max(1, Math.round(zoom)))
    }
  }
  ctx.fillStyle = '#cbd5e1'
  ctx.fillRect(Math.round(x + w * 0.20), Math.round(y + h * 0.62), Math.round(w * 0.16), Math.max(2, Math.round(zoom * 1.4)))
  ctx.fillRect(Math.round(x + w * 0.58), Math.round(y + h * 0.34), Math.max(2, Math.round(zoom * 1.4)), Math.round(h * 0.34))
}

function drawPixelSpecimenTank(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  zoom: number,
): void {
  ctx.fillStyle = '#0f766e'
  roundRect(ctx, x, y, w, h, Math.max(2, zoom * 1.5))
  ctx.fill()
  ctx.fillStyle = 'rgba(125, 211, 252, 0.45)'
  ctx.fillRect(Math.round(x + w * 0.18), Math.round(y + h * 0.16), Math.round(w * 0.64), Math.round(h * 0.62))
  ctx.fillStyle = '#d9f99d'
  ctx.beginPath()
  ctx.arc(x + w * 0.50, y + h * 0.48, Math.max(2, w * 0.13), 0, Math.PI * 2)
  ctx.fill()
}

function drawPixelInspectionArm(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  len: number,
  accent: string,
  zoom: number,
): void {
  ctx.strokeStyle = '#475569'
  ctx.lineWidth = Math.max(2, Math.round(zoom * 1.2))
  ctx.beginPath()
  ctx.moveTo(x, y)
  ctx.lineTo(x + len * 0.45, y - len * 0.15)
  ctx.lineTo(x + len * 0.78, y + len * 0.10)
  ctx.stroke()
  ctx.fillStyle = accent
  ctx.fillRect(Math.round(x + len * 0.74), Math.round(y + len * 0.05), Math.max(3, Math.round(zoom * 2)), Math.max(3, Math.round(zoom * 2)))
}

function drawPixelPowerCoil(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  zoom: number,
): void {
  ctx.fillStyle = '#1f2937'
  roundRect(ctx, x, y, size, size * 0.72, Math.max(2, zoom * 1.5))
  ctx.fill()
  ctx.strokeStyle = '#67e8f9'
  ctx.lineWidth = Math.max(1, Math.round(zoom))
  for (let i = 0; i < 3; i++) {
    ctx.beginPath()
    ctx.arc(x + size * (0.28 + i * 0.20), y + size * 0.36, size * 0.12, 0, Math.PI * 2)
    ctx.stroke()
  }
}

function renderPixelRoomStructure(
  ctx: CanvasRenderingContext2D,
  offsetX: number,
  offsetY: number,
  zoom: number,
): void {
  const s = TILE_SIZE * zoom
  const now = Date.now()
  ctx.save()
  for (const room of Object.values(ROOM_DEFINITIONS)) {
    const profile = getRoomVisualProfile(room.id)
    const accent = ROOM_ACCENT_COLORS[room.id]
    const x = offsetX + room.bounds.col * s
    const y = offsetY + room.bounds.row * s
    const w = room.bounds.w * s
    const h = room.bounds.h * s
    const inset = profile.inset * s
    const innerX = x + inset
    const innerY = y + inset
    const innerW = w - inset * 2
    const innerH = h - inset * 2
    const px = Math.max(1, Math.round(zoom))

    ctx.strokeStyle = accent
    ctx.fillStyle = accent
    ctx.lineWidth = px

    if (profile.pattern === 'command-dais') {
      ctx.globalAlpha = 0.16
      ctx.fillStyle = accent
      ctx.beginPath()
      ctx.moveTo(innerX + innerW * 0.18, innerY + innerH * 0.18)
      ctx.lineTo(innerX + innerW * 0.78, innerY + innerH * 0.18)
      ctx.lineTo(innerX + innerW * 0.62, innerY + innerH * 0.46)
      ctx.lineTo(innerX + innerW * 0.28, innerY + innerH * 0.52)
      ctx.closePath()
      ctx.fill()
      ctx.globalAlpha = 1
      drawPixelConsole(ctx, innerX + innerW * 0.20, innerY + innerH * 0.30, s * 1.75, s * 0.72, accent, zoom)
      drawPixelConsole(ctx, innerX + innerW * 0.48, innerY + innerH * 0.63, s * 1.55, s * 0.64, accent, zoom)
      ctx.strokeStyle = accent
      ctx.globalAlpha = 0.45
      ctx.beginPath()
      ctx.moveTo(innerX + innerW * 0.42, innerY + innerH * 0.24)
      ctx.lineTo(innerX + innerW * 0.42, innerY + innerH * 0.86)
      ctx.lineTo(innerX + innerW * 0.72, innerY + innerH * 0.86)
      ctx.moveTo(innerX + innerW * 0.18, innerY + innerH * 0.68)
      ctx.lineTo(innerX + innerW * 0.60, innerY + innerH * 0.68)
      ctx.stroke()
    } else if (profile.pattern === 'lab-pods') {
      drawPixelCapsule(ctx, innerX + innerW * 0.12, innerY + innerH * 0.14, s * 0.92, s * 1.85, accent, zoom)
      drawPixelCapsule(ctx, innerX + innerW * 0.66, innerY + innerH * 0.18, s * 0.92, s * 1.85, accent, zoom)
      drawPixelConsole(ctx, innerX + innerW * 0.28, innerY + innerH * 0.48, s * 1.8, s * 0.68, accent, zoom)
      ctx.globalAlpha = 0.32
      ctx.beginPath()
      ctx.moveTo(innerX + innerW * 0.18, innerY + innerH * 0.62)
      ctx.bezierCurveTo(innerX + innerW * 0.32, innerY + innerH * 0.30, innerX + innerW * 0.62, innerY + innerH * 0.30, innerX + innerW * 0.78, innerY + innerH * 0.62)
      ctx.stroke()
      ctx.globalAlpha = 0.65
      ctx.fillStyle = '#5f7f42'
      roundRect(ctx, innerX + innerW * 0.67, innerY + innerH * 0.62, s * 0.62, s * 1.35, Math.max(2, 2 * zoom))
      ctx.fill()
    } else if (profile.pattern === 'workshop-bays') {
      ctx.globalAlpha = 0.20
      ctx.fillStyle = '#f6c177'
      ctx.fillRect(Math.round(innerX + innerW * 0.15), Math.round(innerY + innerH * 0.18), Math.round(innerW * 0.68), Math.round(innerH * 0.22))
      ctx.fillRect(Math.round(innerX + innerW * 0.28), Math.round(innerY + innerH * 0.52), Math.round(innerW * 0.44), Math.round(innerH * 0.20))
      drawPixelConsole(ctx, innerX + innerW * 0.20, innerY + innerH * 0.36, s * 1.65, s * 0.68, accent, zoom)
      drawPixelConsole(ctx, innerX + innerW * 0.53, innerY + innerH * 0.62, s * 1.45, s * 0.62, accent, zoom)
      drawPixelCrates(ctx, innerX + innerW * 0.18, innerY + innerH * 0.83, s * 0.65, 3, zoom)
      ctx.strokeStyle = accent
      ctx.globalAlpha = 0.50
      ctx.beginPath()
      ctx.moveTo(innerX + innerW * 0.18, innerY + innerH * 0.25)
      ctx.lineTo(innerX + innerW * 0.82, innerY + innerH * 0.25)
      ctx.lineTo(innerX + innerW * 0.82, innerY + innerH * 0.62)
      ctx.lineTo(innerX + innerW * 0.26, innerY + innerH * 0.62)
      ctx.stroke()
    } else if (profile.pattern === 'server-grid') {
      drawPixelRack(ctx, innerX + innerW * 0.14, innerY + innerH * 0.12, s * 0.75, s * 1.58, accent, zoom)
      drawPixelRack(ctx, innerX + innerW * 0.62, innerY + innerH * 0.12, s * 0.75, s * 1.58, accent, zoom)
      drawPixelConsole(ctx, innerX + innerW * 0.28, innerY + innerH * 0.62, s * 1.55, s * 0.58, accent, zoom)
      ctx.fillStyle = '#dbeafe'
      ctx.fillRect(Math.round(innerX + innerW * 0.38), Math.round(innerY + innerH * 0.34), Math.round(s * 1.28), Math.round(s * 0.72))
      ctx.fillStyle = '#1e293b'
      ctx.fillRect(Math.round(innerX + innerW * 0.43), Math.round(innerY + innerH * 0.42), Math.round(s * 0.90), Math.max(2, Math.round(zoom * 1.6)))
      ctx.fillStyle = '#a78bfa'
      ctx.fillRect(Math.round(innerX + innerW * 0.48), Math.round(innerY + innerH * 0.56), Math.round(s * 0.18), Math.max(2, Math.round(zoom * 1.4)))
      ctx.fillRect(Math.round(innerX + innerW * 0.72), Math.round(innerY + innerH * 0.56), Math.round(s * 0.18), Math.max(2, Math.round(zoom * 1.4)))
      ctx.globalAlpha = 0.26
      ctx.strokeStyle = accent
      ctx.beginPath()
      ctx.moveTo(innerX + innerW * 0.20, innerY + innerH * 0.72)
      ctx.lineTo(innerX + innerW * 0.82, innerY + innerH * 0.72)
      ctx.stroke()
    } else if (profile.pattern === 'core-racks') {
      drawPixelRack(ctx, innerX + innerW * 0.10, innerY + innerH * 0.15, s * 0.68, s * 1.42, accent, zoom)
      drawPixelRack(ctx, innerX + innerW * 0.36, innerY + innerH * 0.15, s * 0.68, s * 1.42, accent, zoom)
      drawPixelRack(ctx, innerX + innerW * 0.62, innerY + innerH * 0.36, s * 0.68, s * 1.42, accent, zoom)
      ctx.fillStyle = '#d9f99d'
      roundRect(ctx, innerX + innerW * 0.70, innerY + innerH * 0.12, s * 0.52, s * 1.02, Math.max(2, zoom * 1.5))
      ctx.fill()
      ctx.fillStyle = '#0f766e'
      roundRect(ctx, innerX + innerW * 0.16, innerY + innerH * 0.68, s * 1.02, s * 0.54, Math.max(2, zoom * 1.5))
      ctx.fill()
      ctx.fillStyle = '#67e8f9'
      ctx.globalAlpha = 0.48
      ctx.beginPath()
      ctx.arc(innerX + innerW * 0.78, innerY + innerH * 0.42, s * 0.18, 0, Math.PI * 2)
      ctx.arc(innerX + innerW * 0.28, innerY + innerH * 0.82, s * 0.16, 0, Math.PI * 2)
      ctx.fill()
      ctx.globalAlpha = 0.32
      ctx.strokeStyle = accent
      ctx.beginPath()
      ctx.moveTo(innerX + innerW * 0.18, innerY + innerH * 0.78)
      ctx.lineTo(innerX + innerW * 0.76, innerY + innerH * 0.78)
      ctx.lineTo(innerX + innerW * 0.76, innerY + innerH * 0.25)
      ctx.stroke()
    } else if (profile.pattern === 'lounge-island') {
      ctx.globalAlpha = 0.18
      ctx.fillStyle = '#f4c26f'
      ctx.beginPath()
      ctx.ellipse(innerX + innerW * 0.50, innerY + innerH * 0.48, innerW * 0.30, innerH * 0.22, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.globalAlpha = 1
      ctx.fillStyle = '#3b82f6'
      roundRect(ctx, innerX + innerW * 0.34, innerY + innerH * 0.36, innerW * 0.32, innerH * 0.20, Math.max(4, 2.4 * zoom))
      ctx.fill()
      ctx.fillStyle = '#84a98c'
      ctx.beginPath()
      ctx.ellipse(innerX + innerW * 0.70, innerY + innerH * 0.35, s * 0.30, s * 0.30, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = accent
      ctx.globalAlpha = 0.36
      ctx.beginPath()
      ctx.moveTo(innerX + innerW * 0.12, innerY + innerH * 0.78)
      ctx.lineTo(innerX + innerW * 0.88, innerY + innerH * 0.78)
      ctx.stroke()
    } else if (profile.pattern === 'delivery-lanes') {
      ctx.globalAlpha = 0.20
      ctx.fillStyle = accent
      ctx.fillRect(Math.round(innerX + innerW * 0.12), Math.round(innerY + innerH * 0.25), Math.round(innerW * 0.76), Math.round(innerH * 0.18))
      ctx.fillRect(Math.round(innerX + innerW * 0.20), Math.round(innerY + innerH * 0.58), Math.round(innerW * 0.62), Math.round(innerH * 0.16))
      ctx.globalAlpha = 1
      drawPixelConsole(ctx, innerX + innerW * 0.20, innerY + innerH * 0.45, s * 1.55, s * 0.62, accent, zoom)
      drawPixelConsole(ctx, innerX + innerW * 0.58, innerY + innerH * 0.46, s * 1.55, s * 0.62, accent, zoom)
      const packetX = innerX + innerW * (0.18 + 0.52 * ((now / 1200) % 1))
      drawPixelCrates(ctx, packetX, innerY + innerH * 0.74, s * 0.55, 2, zoom)
    }

    ctx.globalAlpha = 1
  }
  ctx.restore()
}

function renderPixelShipWalls(
  ctx: CanvasRenderingContext2D,
  tileMap: TileTypeVal[][],
  offsetX: number,
  offsetY: number,
  zoom: number,
): void {
  const rows = tileMap.length
  const cols = rows > 0 ? tileMap[0].length : 0
  if (cols === 0) return

  const s = TILE_SIZE * zoom
  const edge = Math.max(2, Math.round(1.05 * zoom))
  const cap = Math.max(3, Math.round(1.7 * zoom))
  const seam = Math.max(1, Math.round(zoom))
  const isWall = (col: number, row: number): boolean =>
    row >= 0 && row < rows && col >= 0 && col < cols && tileMap[row][col] === TileType.WALL
  const isOpen = (col: number, row: number): boolean =>
    row >= 0 && row < rows && col >= 0 && col < cols && tileMap[row][col] !== TileType.WALL && tileMap[row][col] !== TileType.VOID

  ctx.save()
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (!isWall(c, r)) continue

      const x = Math.round(offsetX + c * s)
      const y = Math.round(offsetY + r * s)
      const w = Math.ceil(s)
      const h = Math.ceil(s)
      const openTop = isOpen(c, r - 1)
      const openRight = isOpen(c + 1, r)
      const openBottom = isOpen(c, r + 1)
      const openLeft = isOpen(c - 1, r)
      const nearOpen = openTop || openRight || openBottom || openLeft

      if (!nearOpen) continue

      if (openTop) {
        ctx.fillStyle = '#2d3b4e'
        ctx.fillRect(x, y, w, cap)
        ctx.fillStyle = '#111827'
        ctx.fillRect(x, y + cap, w, edge)
        ctx.fillStyle = '#ff8a2a'
        ctx.fillRect(x, y + cap + edge, w, seam)
      }
      if (openRight) {
        ctx.fillStyle = '#0b1220'
        ctx.fillRect(x + w - cap, y, cap, h)
        ctx.fillStyle = '#28364a'
        ctx.fillRect(x + w - cap - seam, y, seam, h)
      }
      if (openBottom) {
        ctx.fillStyle = '#0b1220'
        ctx.fillRect(x, y + h - cap, w, cap)
        ctx.fillStyle = '#ff8a2a'
        ctx.fillRect(x, y + h - cap - seam, w, seam)
      }
      if (openLeft) {
        ctx.fillStyle = '#1f2a3a'
        ctx.fillRect(x, y, cap, h)
        ctx.fillStyle = '#070b12'
        ctx.fillRect(x + cap, y, seam, h)
      }

      const horizontalRun = isWall(c - 1, r) && isWall(c + 1, r)
      const verticalRun = isWall(c, r - 1) && isWall(c, r + 1)
      if ((c + r) % 5 === 0 && (horizontalRun || verticalRun)) {
        ctx.fillStyle = '#ff8a2a'
        if (horizontalRun) {
          ctx.fillRect(x + Math.round(w * 0.46), y + Math.round(h * 0.18), seam, Math.round(h * 0.64))
        } else {
          ctx.fillRect(x + Math.round(w * 0.18), y + Math.round(h * 0.46), Math.round(w * 0.64), seam)
        }
      }
    }
  }

  ctx.lineWidth = Math.max(1, Math.round(zoom))
  ctx.strokeStyle = 'rgba(45, 58, 70, 0.62)'
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (!isOpen(c, r)) continue
      const x = Math.round(offsetX + c * s)
      const y = Math.round(offsetY + r * s)
      const doorHorizontal = isWall(c, r - 1) && isWall(c, r + 1) && isOpen(c - 1, r) && isOpen(c + 1, r)
      const doorVertical = isWall(c - 1, r) && isWall(c + 1, r) && isOpen(c, r - 1) && isOpen(c, r + 1)
      if (doorHorizontal) {
        ctx.fillStyle = '#263543'
        ctx.fillRect(Math.round(x + s * 0.12), Math.round(y + s * 0.20), Math.round(s * 0.76), Math.max(2, Math.round(zoom * 1.2)))
        ctx.fillRect(Math.round(x + s * 0.12), Math.round(y + s * 0.74), Math.round(s * 0.76), Math.max(2, Math.round(zoom * 1.2)))
        ctx.fillStyle = 'rgba(126, 214, 220, 0.18)'
        ctx.fillRect(Math.round(x + s * 0.22), Math.round(y + s * 0.46), Math.round(s * 0.56), Math.max(1, Math.round(zoom)))
      } else if (doorVertical) {
        ctx.fillStyle = '#263543'
        ctx.fillRect(Math.round(x + s * 0.20), Math.round(y + s * 0.12), Math.max(2, Math.round(zoom * 1.2)), Math.round(s * 0.76))
        ctx.fillRect(Math.round(x + s * 0.74), Math.round(y + s * 0.12), Math.max(2, Math.round(zoom * 1.2)), Math.round(s * 0.76))
        ctx.fillStyle = 'rgba(126, 214, 220, 0.18)'
        ctx.fillRect(Math.round(x + s * 0.46), Math.round(y + s * 0.22), Math.max(1, Math.round(zoom)), Math.round(s * 0.56))
      }
    }
  }
  ctx.restore()
}

function renderPixelSceneSetDressing(
  ctx: CanvasRenderingContext2D,
  tileMap: TileTypeVal[][],
  offsetX: number,
  offsetY: number,
  zoom: number,
): void {
  const rows = tileMap.length
  const cols = rows > 0 ? tileMap[0].length : 0
  if (cols === 0) return

  const s = TILE_SIZE * zoom
  const px = Math.max(1, Math.round(zoom))

  ctx.save()

  // Soft stage shadow under the whole playable set, closer to a painted scene than a raw grid.
  ctx.fillStyle = 'rgba(0, 0, 0, 0.62)'
  ctx.fillRect(
    Math.round(offsetX + s * 0.8),
    Math.round(offsetY + rows * s - s * 0.62),
    Math.round((cols - 1.6) * s),
    Math.round(s * 0.42),
  )

  renderCorridorGuidePaths(ctx, offsetX, offsetY, zoom)

  for (const room of Object.values(ROOM_DEFINITIONS)) {
    const accent = ROOM_ACCENT_COLORS[room.id]
    const x = offsetX + room.bounds.col * s
    const y = offsetY + room.bounds.row * s
    const w = room.bounds.w * s
    const h = room.bounds.h * s
    const roomKey = room.id

    const gradient = ctx.createLinearGradient(x, y, x + w, y + h)
    gradient.addColorStop(0, `${ROOM_DARK_FILLS[room.id]}f2`)
    gradient.addColorStop(0.52, '#111827e8')
    gradient.addColorStop(1, '#050914f5')
    fillRoomPlatform(ctx, room.id, offsetX, offsetY, zoom, gradient, `${accent}99`)

    ctx.save()
    traceRoomPlatformPath(ctx, room.id, offsetX, offsetY, zoom)
    ctx.clip()
    ctx.fillStyle = 'rgba(255, 255, 255, 0.035)'
    for (let yy = y + s * 0.8; yy < y + h - s * 0.4; yy += s * 0.9) {
      ctx.fillRect(Math.round(x + s * 0.4), Math.round(yy), Math.round(w - s * 0.8), Math.max(1, Math.round(zoom)))
    }
    ctx.fillStyle = accent
    ctx.globalAlpha = 0.42
    ctx.fillRect(Math.round(x + s * 0.42), Math.round(y + s * 0.46), Math.round(w - s * 0.84), Math.max(2, Math.round(zoom * 1.6)))
    ctx.globalAlpha = 1
    ctx.restore()

    // Painted local light pools give each room a focal object, like a composed game room background.
    ctx.save()
    traceRoomPlatformPath(ctx, room.id, offsetX, offsetY, zoom)
    ctx.clip()
    ctx.globalAlpha = 0.12
    ctx.fillStyle = accent
    if (roomKey === 'dispatch') {
      ctx.fillRect(Math.round(x + w * 0.18), Math.round(y + h * 0.24), Math.round(w * 0.58), Math.round(h * 0.28))
      ctx.fillRect(Math.round(x + w * 0.26), Math.round(y + h * 0.64), Math.round(w * 0.46), Math.round(h * 0.18))
    } else if (roomKey === 'research') {
      for (let i = 0; i < 3; i++) {
        ctx.fillRect(Math.round(x + w * (0.18 + i * 0.18)), Math.round(y + h * (0.22 + (i % 2) * 0.28)), Math.round(s * 0.78), Math.round(s * 0.78))
      }
    } else if (roomKey === 'build') {
      for (let i = 0; i < 4; i++) {
        ctx.fillRect(Math.round(x + w * 0.17), Math.round(y + h * (0.20 + i * 0.15)), Math.round(w * 0.70), Math.max(2, Math.round(zoom * 1.8)))
      }
    } else if (roomKey === 'test' || roomKey === 'infra') {
      const rackCols = roomKey === 'test' ? 4 : 3
      for (let i = 0; i < rackCols; i++) {
        ctx.fillRect(Math.round(x + w * (0.16 + i * 0.18)), Math.round(y + h * 0.14), Math.round(s * 0.62), Math.round(s * 1.08))
      }
    } else if (roomKey === 'delivery') {
      ctx.fillRect(Math.round(x + w * 0.14), Math.round(y + h * 0.30), Math.round(w * 0.72), Math.round(h * 0.34))
    } else if (roomKey === 'meeting' || roomKey === 'rest') {
      ctx.fillRect(Math.round(x + w * 0.28), Math.round(y + h * 0.30), Math.round(w * 0.44), Math.round(h * 0.44))
    }
    ctx.globalAlpha = 1
    ctx.restore()

  }

  ctx.restore()
}

function renderCozyPixelRoomDetails(
  ctx: CanvasRenderingContext2D,
  offsetX: number,
  offsetY: number,
  zoom: number,
): void {
  const s = TILE_SIZE * zoom
  const px = Math.max(1, Math.round(zoom))
  ctx.save()

  for (const room of Object.values(ROOM_DEFINITIONS)) {
    const accent = ROOM_ACCENT_COLORS[room.id]
    const x = offsetX + room.bounds.col * s
    const y = offsetY + room.bounds.row * s
    const w = room.bounds.w * s
    const h = room.bounds.h * s

    ctx.save()
    traceRoomPlatformPath(ctx, room.id, offsetX, offsetY, zoom)
    ctx.clip()

    if (room.id === 'dispatch') {
      drawPixelRouteBoard(ctx, x + w * 0.10, y + h * 0.08, s * 1.10, s * 0.70, accent, zoom)
      drawPixelToy(ctx, x + w * 0.70, y + h * 0.22, s * 0.58, '#ef4444', zoom)
      drawPixelMat(ctx, x + w * 0.16, y + h * 0.62, s * 1.35, s * 0.42, accent, zoom)
      ctx.fillStyle = '#f2c86b'
      ctx.fillRect(Math.round(x + w * 0.12), Math.round(y + h * 0.18), Math.round(s * 0.16), Math.round(h * 0.52))
      ctx.fillRect(Math.round(x + w * 0.10), Math.round(y + h * 0.68), Math.round(w * 0.48), Math.max(2, Math.round(zoom * 1.5)))
      ctx.fillStyle = '#334155'
      ctx.fillRect(Math.round(x + w * 0.56), Math.round(y + h * 0.18), Math.round(s * 0.92), Math.round(s * 0.58))
      ctx.fillStyle = '#f8fafc'
      ctx.fillRect(Math.round(x + w * 0.60), Math.round(y + h * 0.25), Math.round(s * 0.16), Math.max(2, px))
      ctx.fillStyle = accent
      ctx.fillRect(Math.round(x + w * 0.78), Math.round(y + h * 0.25), Math.round(s * 0.22), Math.max(2, px))
    } else if (room.id === 'research') {
      drawPixelShelf(ctx, x + w * 0.08, y + h * 0.10, s * 1.25, s * 1.30, zoom)
      drawPixelSpecimenTank(ctx, x + w * 0.72, y + h * 0.12, s * 0.62, s * 1.15, zoom)
      drawPixelToy(ctx, x + w * 0.86, y + h * 0.74, s * 0.38, '#38bdf8', zoom)
      ctx.fillStyle = '#7dd3fc'
      ctx.globalAlpha = 0.24
      ctx.beginPath()
      ctx.arc(x + w * 0.30, y + h * 0.78, s * 0.26, 0, Math.PI * 2)
      ctx.arc(x + w * 0.76, y + h * 0.42, s * 0.18, 0, Math.PI * 2)
      ctx.fill()
      ctx.globalAlpha = 1
      ctx.fillStyle = '#8b5a38'
      ctx.fillRect(Math.round(x + w * 0.72), Math.round(y + h * 0.70), Math.round(s * 0.34), Math.round(s * 0.28))
      ctx.fillStyle = '#3f7b45'
      ctx.fillRect(Math.round(x + w * 0.70), Math.round(y + h * 0.54), Math.round(s * 0.44), Math.round(s * 0.30))
    } else if (room.id === 'build') {
      drawPixelToolPegboard(ctx, x + w * 0.62, y + h * 0.10, s * 0.92, s * 0.72, zoom)
      drawPixelCrates(ctx, x + w * 0.78, y + h * 0.86, s * 0.40, 3, zoom)
      drawPixelMat(ctx, x + w * 0.26, y + h * 0.78, s * 1.10, s * 0.34, '#f59e0b', zoom)
      ctx.fillStyle = '#71717a'
      ctx.fillRect(Math.round(x + w * 0.16), Math.round(y + h * 0.78), Math.round(s * 0.78), Math.round(s * 0.42))
      ctx.fillStyle = '#e5e7eb'
      ctx.fillRect(Math.round(x + w * 0.22), Math.round(y + h * 0.70), Math.round(s * 0.52), Math.round(s * 0.18))
    } else if (room.id === 'test') {
      ctx.fillStyle = '#1e293b'
      ctx.fillRect(Math.round(x + w * 0.38), Math.round(y + h * 0.36), Math.round(s * 1.20), Math.round(s * 0.64))
      ctx.fillStyle = '#bfdbfe'
      ctx.fillRect(Math.round(x + w * 0.44), Math.round(y + h * 0.44), Math.round(s * 0.72), Math.max(2, px * 2))
      ctx.fillStyle = '#f8fafc'
      ctx.fillRect(Math.round(x + w * 0.58), Math.round(y + h * 0.56), Math.round(s * 0.74), Math.round(s * 0.42))
      ctx.strokeStyle = '#a78bfa'
      ctx.globalAlpha = 0.22
      for (let i = 0; i < 3; i++) {
        ctx.strokeRect(
          Math.round(x + w * (0.18 + i * 0.18)) + 0.5,
          Math.round(y + h * 0.58) + 0.5,
          Math.round(s * 0.72),
          Math.round(s * 0.52),
        )
      }
      ctx.globalAlpha = 1
      drawPixelInspectionArm(ctx, x + w * 0.68, y + h * 0.74, s * 0.85, accent, zoom)
    } else if (room.id === 'infra') {
      ctx.fillStyle = '#334155'
      ctx.fillRect(Math.round(x + w * 0.66), Math.round(y + h * 0.12), Math.round(s * 0.48), Math.round(s * 1.10))
      ctx.fillStyle = '#67e8f9'
      for (let i = 0; i < 3; i++) {
        ctx.fillRect(Math.round(x + w * 0.72), Math.round(y + h * (0.22 + i * 0.16)), Math.max(2, px * 2), Math.max(2, px * 2))
      }
      ctx.strokeStyle = '#22d3ee'
      ctx.globalAlpha = 0.18
      ctx.beginPath()
      ctx.moveTo(x + w * 0.16, y + h * 0.70)
      ctx.lineTo(x + w * 0.46, y + h * 0.70)
      ctx.lineTo(x + w * 0.46, y + h * 0.38)
      ctx.moveTo(x + w * 0.62, y + h * 0.78)
      ctx.lineTo(x + w * 0.78, y + h * 0.52)
      ctx.stroke()
      ctx.globalAlpha = 1
      ctx.fillStyle = '#d9f99d'
      ctx.fillRect(Math.round(x + w * 0.78), Math.round(y + h * 0.20), Math.round(s * 0.22), Math.round(s * 0.44))
      drawPixelPowerCoil(ctx, x + w * 0.72, y + h * 0.76, s * 0.66, zoom)
      drawPixelMat(ctx, x + w * 0.12, y + h * 0.72, s * 1.25, s * 0.36, '#22d3ee', zoom)
    } else if (room.id === 'rest' || room.id === 'meeting') {
      drawPixelSleepBubble(ctx, x + w * 0.58, y + h * 0.08, zoom)
      drawPixelPlant(ctx, x + w * 0.76, y + h * 0.36, s * 0.78, zoom)
      drawPixelToy(ctx, x + w * 0.30, y + h * 0.68, s * 0.62, '#22c55e', zoom)
      drawPixelSideCabinet(ctx, x + w * 0.12, y + h * 0.58, s * 0.42, s * 0.58, zoom)
      ctx.fillStyle = '#f2c86b'
      ctx.beginPath()
      ctx.arc(x + w * 0.20, y + h * 0.36, s * 0.18, 0, Math.PI * 2)
      ctx.fill()
    } else if (room.id === 'delivery') {
      drawPixelSideCabinet(ctx, x + w * 0.10, y + h * 0.16, s * 0.56, s * 0.78, zoom)
      drawPixelCrates(ctx, x + w * 0.78, y + h * 0.84, s * 0.42, 3, zoom)
      drawPixelMat(ctx, x + w * 0.26, y + h * 0.70, s * 1.20, s * 0.34, accent, zoom)
      ctx.fillStyle = '#f8fafc'
      ctx.fillRect(Math.round(x + w * 0.14), Math.round(y + h * 0.18), Math.round(s * 1.12), Math.round(s * 0.56))
      ctx.fillStyle = accent
      ctx.fillRect(Math.round(x + w * 0.22), Math.round(y + h * 0.32), Math.round(s * 0.62), Math.max(2, px))
    }
    ctx.restore()
  }

  ctx.restore()
}

function renderPixelBaseDepthOverlay(
  ctx: CanvasRenderingContext2D,
  offsetX: number,
  offsetY: number,
  zoom: number,
): void {
  const s = TILE_SIZE * zoom
  ctx.save()
  for (const room of Object.values(ROOM_DEFINITIONS)) {
    const accent = ROOM_ACCENT_COLORS[room.id]
    const rail = Math.max(3, Math.round(s * 0.12))

    traceRoomPlatformPath(ctx, room.id, offsetX + rail, offsetY + rail, zoom)
    ctx.fillStyle = 'rgba(0, 0, 0, 0.08)'
    ctx.fill()

    traceRoomPlatformPath(ctx, room.id, offsetX, offsetY, zoom)
    ctx.strokeStyle = `${accent}44`
    ctx.globalAlpha = room.id === 'rest' || room.id === 'meeting' ? 0.12 : 0.26
    ctx.lineWidth = Math.max(1, Math.round(zoom))
    ctx.stroke()
    ctx.globalAlpha = 1
  }
  ctx.restore()
}

function renderPixelRoomFloorPatterns(
  ctx: CanvasRenderingContext2D,
  offsetX: number,
  offsetY: number,
  zoom: number,
): void {
  const s = TILE_SIZE * zoom
  ctx.save()
  for (const room of Object.values(ROOM_DEFINITIONS)) {
    const profile = getRoomVisualProfile(room.id)
    const accent = ROOM_ACCENT_COLORS[room.id]
    const x = offsetX + room.bounds.col * s
    const y = offsetY + room.bounds.row * s
    const w = room.bounds.w * s
    const h = room.bounds.h * s
    const pad = s * 0.55
    const left = x + pad
    const top = y + pad
    const right = x + w - pad
    const bottom = y + h - pad
    const step = Math.max(6, Math.round(s * 0.5))

    traceRoomPlatformPath(ctx, room.id, offsetX, offsetY, zoom)
    ctx.clip()

    if (profile.floorPattern === 'radial-dais') {
      ctx.globalAlpha = 0.18
      ctx.fillStyle = accent
      ctx.fillRect(Math.round(left + (right - left) * 0.18), Math.round(top + (bottom - top) * 0.18), Math.round((right - left) * 0.64), Math.round((bottom - top) * 0.34))
      ctx.globalAlpha = 0.24
      for (let i = 0; i < 5; i++) {
        const yy = top + (bottom - top) * (0.22 + i * 0.13)
        ctx.fillRect(Math.round(left + (right - left) * 0.22), Math.round(yy), Math.round((right - left) * 0.56), Math.max(1, Math.round(zoom)))
      }
    } else if (profile.floorPattern === 'checker-lab') {
      for (let yy = top; yy < bottom; yy += step) {
        for (let xx = left; xx < right; xx += step) {
          const idx = Math.floor((xx - left) / step) + Math.floor((yy - top) / step)
          ctx.globalAlpha = idx % 2 === 0 ? 0.10 : 0.035
          ctx.fillStyle = accent
          ctx.fillRect(Math.round(xx), Math.round(yy), Math.ceil(step), Math.ceil(step))
        }
      }
    } else if (profile.floorPattern === 'stripe-workshop') {
      ctx.globalAlpha = 0.13
      ctx.fillStyle = accent
      for (let xx = left - h; xx < right; xx += step * 1.4) {
        ctx.save()
        ctx.translate(xx, top)
        ctx.rotate(-Math.PI / 8)
        ctx.fillRect(0, 0, Math.max(2, Math.round(zoom * 1.5)), h * 1.5)
        ctx.restore()
      }
    } else if (profile.floorPattern === 'rack-grate') {
      ctx.globalAlpha = 0.10
      ctx.strokeStyle = accent
      ctx.lineWidth = Math.max(1, Math.round(zoom))
      for (let xx = left; xx <= right; xx += step) {
        ctx.beginPath()
        ctx.moveTo(Math.round(xx) + 0.5, top)
        ctx.lineTo(Math.round(xx) + 0.5, bottom)
        ctx.stroke()
      }
      for (let yy = top; yy <= bottom; yy += step) {
        ctx.beginPath()
        ctx.moveTo(left, Math.round(yy) + 0.5)
        ctx.lineTo(right, Math.round(yy) + 0.5)
        ctx.stroke()
      }
    } else if (profile.floorPattern === 'cable-core') {
      ctx.globalAlpha = 0.18
      ctx.strokeStyle = accent
      ctx.lineWidth = Math.max(2, Math.round(zoom * 1.3))
      const midY = top + (bottom - top) * 0.55
      ctx.beginPath()
      ctx.moveTo(left + step, midY)
      ctx.lineTo(left + (right - left) * 0.34, midY)
      ctx.lineTo(left + (right - left) * 0.34, top + step)
      ctx.moveTo(left + (right - left) * 0.50, bottom - step)
      ctx.lineTo(left + (right - left) * 0.50, midY)
      ctx.lineTo(right - step, midY)
      ctx.stroke()
    } else if (profile.floorPattern === 'rug-lounge') {
      ctx.globalAlpha = 0.12
      ctx.fillStyle = accent
      roundRect(
        ctx,
        Math.round(left + (right - left) * 0.28),
        Math.round(top + (bottom - top) * 0.31),
        Math.round((right - left) * 0.44),
        Math.round((bottom - top) * 0.28),
        Math.max(4, zoom * 2.5),
      )
      ctx.fill()
    } else if (profile.floorPattern === 'lane-depot') {
      ctx.globalAlpha = 0.18
      ctx.fillStyle = accent
      for (let i = 0; i < 4; i++) {
        const yy = top + (bottom - top) * (0.18 + i * 0.18)
        ctx.fillRect(Math.round(left + step), Math.round(yy), Math.round(right - left - step * 2), Math.max(2, Math.round(zoom * 1.4)))
      }
      ctx.globalAlpha = 0.14
      ctx.fillStyle = '#ffffff'
      for (let xx = left + step; xx < right - step; xx += step * 2) {
        ctx.fillRect(Math.round(xx), Math.round(top + (bottom - top) * 0.76), Math.max(2, Math.round(zoom * 1.2)), Math.max(2, Math.round(zoom * 1.2)))
      }
    }
    ctx.globalAlpha = 1
    ctx.restore()
    ctx.save()
  }
  ctx.restore()
}

function renderPixelTaskFlow(
  ctx: CanvasRenderingContext2D,
  offsetX: number,
  offsetY: number,
  zoom: number,
): void {
  const s = TILE_SIZE * zoom
  const t = (Date.now() / 700) % 1
  const lanes = [
    { from: [7, 6], to: [8, 6], color: ROOM_ACCENT_COLORS.research },
    { from: [14, 6], to: [15, 6], color: ROOM_ACCENT_COLORS.build },
    { from: [21, 6], to: [22, 6], color: ROOM_ACCENT_COLORS.test },
    { from: [14.5, 13], to: [14.5, 14], color: ROOM_ACCENT_COLORS.meeting },
    { from: [19, 16.5], to: [20, 16.5], color: ROOM_ACCENT_COLORS.delivery },
  ]

  ctx.save()
  for (const lane of lanes) {
    const x1 = offsetX + lane.from[0] * s
    const y1 = offsetY + lane.from[1] * s
    const x2 = offsetX + lane.to[0] * s
    const y2 = offsetY + lane.to[1] * s
    ctx.strokeStyle = lane.color
    ctx.globalAlpha = 0.22
    ctx.lineWidth = Math.max(2, Math.round(zoom))
    ctx.beginPath()
    ctx.moveTo(x1, y1)
    ctx.lineTo(x2, y2)
    ctx.stroke()

    const px = x1 + (x2 - x1) * t
    const py = y1 + (y2 - y1) * t
    const size = Math.max(3, Math.round(1.4 * zoom))
    ctx.globalAlpha = 0.38
    ctx.fillStyle = lane.color
    ctx.fillRect(Math.round(px - size / 2), Math.round(py - size / 2), size, size)
  }
  ctx.restore()
}

function renderPixelOfficeSignage(
  ctx: CanvasRenderingContext2D,
  offsetX: number,
  offsetY: number,
  zoom: number,
  cols: number,
  rows: number,
): void {
  const s = TILE_SIZE * zoom
  const mapX = offsetX
  const mapY = offsetY
  const mapW = cols * s
  const mapH = rows * s
  ctx.save()

  const plaqueW = Math.max(130, 52 * zoom)
  const plaqueH = Math.max(20, 8 * zoom)
  const plaqueX = mapX + mapW / 2 - plaqueW / 2
  const plaqueY = mapY + mapH - plaqueH - Math.max(6, 2 * zoom)
  ctx.fillStyle = '#8f4b34'
  ctx.fillRect(Math.round(plaqueX), Math.round(plaqueY), Math.round(plaqueW), Math.round(plaqueH))
  ctx.fillStyle = '#d1784b'
  ctx.fillRect(Math.round(plaqueX + 2 * zoom), Math.round(plaqueY + 2 * zoom), Math.round(plaqueW - 4 * zoom), Math.max(2, Math.round(zoom * 1.4)))
  ctx.fillStyle = '#5d2f2a'
  ctx.fillRect(Math.round(plaqueX), Math.round(plaqueY + plaqueH - Math.max(3, zoom)), Math.round(plaqueW), Math.max(3, Math.round(zoom)))
  ctx.strokeStyle = '#f2c06f'
  ctx.lineWidth = Math.max(1, Math.round(zoom))
  ctx.strokeRect(Math.round(plaqueX + 2 * zoom) + 0.5, Math.round(plaqueY + 2 * zoom) + 0.5, Math.round(plaqueW - 4 * zoom), Math.round(plaqueH - 4 * zoom))
  ctx.fillStyle = '#ffe0a3'
  for (const starX of [plaqueX + 13 * zoom, plaqueX + plaqueW - 13 * zoom]) {
    ctx.beginPath()
    ctx.moveTo(starX, plaqueY + plaqueH * 0.34)
    ctx.lineTo(starX + 2 * zoom, plaqueY + plaqueH * 0.48)
    ctx.lineTo(starX + 0.8 * zoom, plaqueY + plaqueH * 0.66)
    ctx.lineTo(starX - 0.8 * zoom, plaqueY + plaqueH * 0.66)
    ctx.lineTo(starX - 2 * zoom, plaqueY + plaqueH * 0.48)
    ctx.closePath()
    ctx.fill()
  }
  ctx.fillStyle = '#ffe0a3'
  ctx.font = `bold ${Math.max(11, Math.round(4.6 * zoom))}px sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('AI Agents Room', Math.round(plaqueX + plaqueW / 2), Math.round(plaqueY + plaqueH / 2))

  const corner = Math.max(12, 5 * zoom)
  ctx.fillStyle = 'rgba(255, 209, 102, 0.72)'
  ctx.fillRect(Math.round(mapX + s), Math.round(mapY + s), corner, Math.max(2, Math.round(zoom)))
  ctx.fillRect(Math.round(mapX + s), Math.round(mapY + s), Math.max(2, Math.round(zoom)), corner)
  ctx.fillRect(Math.round(mapX + mapW - s - corner), Math.round(mapY + s), corner, Math.max(2, Math.round(zoom)))
  ctx.fillRect(Math.round(mapX + mapW - s), Math.round(mapY + s), Math.max(2, Math.round(zoom)), corner)
  ctx.restore()
}

function renderChibiBaseShell(
  ctx: CanvasRenderingContext2D,
  offsetX: number,
  offsetY: number,
  zoom: number,
): void {
  const s = TILE_SIZE * zoom
  const lift = Math.max(5, 2.6 * zoom)

  ctx.save()
  ctx.shadowColor = 'rgba(0, 0, 0, 0.35)'
  ctx.shadowBlur = Math.max(4, 2 * zoom)
  ctx.shadowOffsetY = Math.max(3, 1.5 * zoom)

  const roomKeys = new Set<string>()
  for (const room of Object.values(ROOM_DEFINITIONS)) {
    const key = `${room.bounds.col},${room.bounds.row},${room.bounds.w},${room.bounds.h}`
    if (roomKeys.has(key)) continue
    roomKeys.add(key)

    const accent = ROOM_ACCENT_COLORS[room.id]
    const x = offsetX + room.bounds.col * s
    const y = offsetY + room.bounds.row * s
    const w = room.bounds.w * s
    const h = room.bounds.h * s

    ctx.fillStyle = 'rgba(0, 0, 0, 0.20)'
    ctx.fillRect(Math.round(x + lift), Math.round(y + lift), Math.round(w), Math.round(h))

    ctx.fillStyle = 'rgba(16, 25, 40, 0.36)'
    ctx.fillRect(Math.round(x), Math.round(y + lift), Math.round(w), Math.round(h - lift))

    const floorGrad = ctx.createLinearGradient(x, y, x + w, y + h)
    floorGrad.addColorStop(0, 'rgba(255,255,255,0.10)')
    floorGrad.addColorStop(0.45, 'rgba(255,255,255,0.02)')
    floorGrad.addColorStop(1, 'rgba(0,0,0,0.10)')
    ctx.fillStyle = floorGrad
    ctx.fillRect(Math.round(x + s * 0.25), Math.round(y + s * 0.25), Math.round(w - s * 0.5), Math.round(h - s * 0.5))

    const rail = Math.max(3, Math.round(s * 0.16))
    ctx.fillStyle = 'rgba(45, 59, 84, 0.72)'
    ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), rail)
    ctx.fillRect(Math.round(x), Math.round(y), rail, Math.round(h))
    ctx.fillRect(Math.round(x + w - rail), Math.round(y), rail, Math.round(h))
    ctx.fillRect(Math.round(x), Math.round(y + h - rail), Math.round(w), rail)

    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)'
    ctx.fillRect(Math.round(x + rail), Math.round(y + rail), Math.round(w - rail * 2), Math.max(1, Math.round(zoom)))
    ctx.fillRect(Math.round(x + rail), Math.round(y + rail), Math.max(1, Math.round(zoom)), Math.round(h - rail * 2))

    ctx.shadowBlur = 0
    ctx.strokeStyle = accent
    ctx.globalAlpha = 0.52
    ctx.lineWidth = Math.max(1, Math.round(zoom))
    ctx.strokeRect(Math.round(x + s * 0.38) + 0.5, Math.round(y + s * 0.38) + 0.5, Math.round(w - s * 0.76), Math.round(h - s * 0.76))

    ctx.globalAlpha = 0.85
    const nodeSize = Math.max(3, Math.round(1.5 * zoom))
    const nodes = [
      [x + s * 0.6, y + s * 0.6],
      [x + w - s * 0.6, y + s * 0.6],
      [x + s * 0.6, y + h - s * 0.6],
      [x + w - s * 0.6, y + h - s * 0.6],
    ]
    ctx.fillStyle = accent
    for (const [nx, ny] of nodes) {
      ctx.fillRect(Math.round(nx - nodeSize / 2), Math.round(ny - nodeSize / 2), nodeSize, nodeSize)
    }
    ctx.globalAlpha = 1
    ctx.shadowBlur = Math.max(4, 2 * zoom)
  }

  ctx.restore()
}

function isChibiBaseLayout(cols: number, rows: number): boolean {
  return getBaseRenderMode(cols, rows) === 'chibi-base'
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + rr, y)
  ctx.lineTo(x + w - rr, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr)
  ctx.lineTo(x + w, y + h - rr)
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h)
  ctx.lineTo(x + rr, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr)
  ctx.lineTo(x, y + rr)
  ctx.quadraticCurveTo(x, y, x + rr, y)
}

function renderChibiBaseBackdrop(
  ctx: CanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
): void {
  const bg = ctx.createLinearGradient(0, 0, canvasWidth, canvasHeight)
  bg.addColorStop(0, '#06111f')
  bg.addColorStop(0.55, '#0b1324')
  bg.addColorStop(1, '#050812')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, canvasWidth, canvasHeight)
}

function renderChibiRoomDevices(
  ctx: CanvasRenderingContext2D,
  roomId: string,
  x: number,
  y: number,
  w: number,
  h: number,
  zoom: number,
): void {
  const accent = ROOM_ACCENT_COLORS[roomId as keyof typeof ROOM_ACCENT_COLORS]
  const unit = TILE_SIZE * zoom
  ctx.save()
  ctx.lineWidth = Math.max(1, Math.round(zoom))

  const drawConsole = (cx: number, cy: number, cw: number, ch: number) => {
    const top = cy - ch * 0.18
    ctx.fillStyle = '#5b3f2c'
    roundRect(ctx, cx, cy, cw, ch, 3 * zoom)
    ctx.fill()
    ctx.fillStyle = '#8b6a3f'
    ctx.fillRect(cx + cw * 0.08, top, cw * 0.84, ch * 0.36)
    ctx.fillStyle = '#7dd3fc'
    ctx.fillRect(cx + cw * 0.38, top + ch * 0.06, cw * 0.28, ch * 0.22)
    ctx.fillStyle = 'rgba(255,255,255,0.28)'
    ctx.fillRect(cx + cw * 0.43, top + ch * 0.08, cw * 0.08, ch * 0.2)
  }

  const drawServer = (cx: number, cy: number, cw: number, ch: number) => {
    ctx.fillStyle = '#172033'
    roundRect(ctx, cx, cy, cw, ch, 2 * zoom)
    ctx.fill()
    ctx.strokeStyle = '#42526f'
    ctx.stroke()
    for (let i = 0; i < 5; i++) {
      const yy = cy + ch * (0.14 + i * 0.16)
      ctx.fillStyle = '#26364f'
      ctx.fillRect(cx + cw * 0.12, yy, cw * 0.76, Math.max(2, 1.5 * zoom))
      ctx.fillStyle = i % 2 === 0 ? '#22d3ee' : accent
      ctx.fillRect(cx + cw * 0.18, yy, Math.max(2, 1.5 * zoom), Math.max(2, 1.5 * zoom))
    }
  }

  if (roomId === 'infra' || roomId === 'test') {
    drawServer(x + w * 0.16, y + h * 0.18, unit * 0.85, unit * 1.75)
    drawServer(x + w * 0.36, y + h * 0.18, unit * 0.85, unit * 1.75)
    drawServer(x + w * 0.70, y + h * 0.18, unit * 0.85, unit * 1.75)
  } else {
    drawConsole(x + w * 0.16, y + h * 0.40, unit * 1.8, unit * 0.9)
    if (roomId !== 'dispatch') drawConsole(x + w * 0.55, y + h * 0.58, unit * 1.8, unit * 0.9)
  }

  if (roomId === 'research') {
    ctx.fillStyle = '#5f7f42'
    roundRect(ctx, x + w * 0.66, y + h * 0.20, unit * 0.75, unit * 1.4, 3 * zoom)
    ctx.fill()
    ctx.fillStyle = '#d8b35a'
    for (let i = 0; i < 4; i++) ctx.fillRect(x + w * 0.70, y + h * 0.28 + i * unit * 0.25, unit * 0.46, Math.max(2, 1.3 * zoom))
  }

  ctx.strokeStyle = accent
  ctx.globalAlpha = 0.28
  ctx.beginPath()
  ctx.moveTo(x + w * 0.12, y + h * 0.78)
  ctx.lineTo(x + w * 0.88, y + h * 0.78)
  ctx.moveTo(x + w * 0.22, y + h * 0.22)
  ctx.lineTo(x + w * 0.22, y + h * 0.82)
  ctx.stroke()
  ctx.globalAlpha = 1
  ctx.restore()
}

function renderChibiBaseScene(
  ctx: CanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
  characters: Character[],
  offsetX: number,
  offsetY: number,
  zoom: number,
  officeTheme?: OfficeTheme,
): void {
  renderChibiBaseBackdrop(ctx, canvasWidth, canvasHeight)
  const s = TILE_SIZE * zoom
  const rooms = officeTheme?.rooms ?? ROOM_DEFINITIONS
  const occupancy = getRoomOccupancy(characters, rooms)
  const drawnBounds = new Set<string>()

  ctx.save()
  for (const room of Object.values(rooms)) {
    const key = `${room.bounds.col},${room.bounds.row},${room.bounds.w},${room.bounds.h}`
    if (drawnBounds.has(key)) continue
    drawnBounds.add(key)

    const accent = ROOM_ACCENT_COLORS[room.id]
    const fill = ROOM_DARK_FILLS[room.id]
    const x = offsetX + room.bounds.col * s
    const y = offsetY + room.bounds.row * s
    const w = room.bounds.w * s
    const h = room.bounds.h * s
    const radius = Math.max(8, 3.5 * zoom)
    const lift = Math.max(8, 3.2 * zoom)

    ctx.fillStyle = 'rgba(0,0,0,0.34)'
    roundRect(ctx, x + lift, y + lift, w, h, radius)
    ctx.fill()

    const wall = ctx.createLinearGradient(x, y, x, y + h)
    wall.addColorStop(0, '#34445e')
    wall.addColorStop(0.18, '#263653')
    wall.addColorStop(1, '#111a2b')
    ctx.fillStyle = wall
    roundRect(ctx, x, y, w, h, radius)
    ctx.fill()

    const inset = Math.max(7, 3 * zoom)
    const floor = ctx.createLinearGradient(x + inset, y + inset, x + w - inset, y + h - inset)
    floor.addColorStop(0, fill)
    floor.addColorStop(1, '#101827')
    ctx.fillStyle = floor
    roundRect(ctx, x + inset, y + inset, w - inset * 2, h - inset * 2, radius * 0.55)
    ctx.fill()

    ctx.strokeStyle = 'rgba(255,255,255,0.16)'
    ctx.lineWidth = Math.max(1, Math.round(zoom))
    roundRect(ctx, x + inset, y + inset, w - inset * 2, h - inset * 2, radius * 0.55)
    ctx.stroke()

    ctx.strokeStyle = accent
    ctx.globalAlpha = 0.55
    ctx.lineWidth = Math.max(2, Math.round(1.2 * zoom))
    roundRect(ctx, x + inset * 1.4, y + inset * 1.4, w - inset * 2.8, h - inset * 2.8, radius * 0.35)
    ctx.stroke()
    ctx.globalAlpha = 1

    renderChibiRoomDevices(ctx, room.id, x + inset, y + inset, w - inset * 2, h - inset * 2, zoom)

    ctx.fillStyle = 'rgba(4,10,18,0.78)'
    roundRect(ctx, x + inset, y + inset * 0.75, Math.max(48, room.name.length * 8 * zoom), Math.max(16, 7 * zoom), 4 * zoom)
    ctx.fill()
    ctx.fillStyle = accent
    ctx.font = `bold ${Math.max(10, Math.round(4.5 * zoom))}px sans-serif`
    ctx.textBaseline = 'middle'
    ctx.fillText(`${room.name} ${occupancy[room.id]}`, x + inset * 1.35, y + inset * 0.75 + Math.max(8, 3.5 * zoom))
  }

  // Corridors as luminous base paths.
  ctx.globalAlpha = 0.5
  ctx.strokeStyle = '#9ca3af'
  ctx.lineWidth = Math.max(4, 1.8 * zoom)
  ctx.beginPath()
  ctx.moveTo(offsetX + 7.5 * s, offsetY + 6.5 * s)
  ctx.lineTo(offsetX + 21.5 * s, offsetY + 6.5 * s)
  ctx.moveTo(offsetX + 14.5 * s, offsetY + 6.5 * s)
  ctx.lineTo(offsetX + 14.5 * s, offsetY + 16.5 * s)
  ctx.moveTo(offsetX + 4.5 * s, offsetY + 13.5 * s)
  ctx.lineTo(offsetX + 25 * s, offsetY + 13.5 * s)
  ctx.stroke()
  ctx.globalAlpha = 1
  ctx.restore()
}

function renderChibiAgents(
  ctx: CanvasRenderingContext2D,
  characters: Character[],
  offsetX: number,
  offsetY: number,
  zoom: number,
  selectedAgentId: number | null,
  hoveredAgentId: number | null,
): void {
  const drawables: ZDrawable[] = []
  const hairPalette = ['#111827', '#1f2937', '#7c2d12', '#eab308', '#e5e7eb', '#312e81']
  const accentPalette = ['#f97316', '#38bdf8', '#22c55e', '#e879f9', '#facc15', '#fb7185']

  for (const ch of characters) {
    if (ch.isLobster || ch.isCat) continue
    const x = offsetX + ch.x * zoom
    const y = offsetY + ch.y * zoom
    const hair = hairPalette[Math.abs(ch.palette) % hairPalette.length]
    const accent = accentPalette[Math.abs(ch.palette) % accentPalette.length]
    const isSelected = selectedAgentId !== null && ch.id === selectedAgentId
    const isHovered = hoveredAgentId !== null && ch.id === hoveredAgentId
    drawables.push({
      zY: ch.y,
      draw: (c) => {
        const scale = zoom
        const unit = Math.max(2, scale)
        const bodyW = Math.max(18, 8.0 * scale)
        const bodyH = Math.max(24, 10.5 * scale)
        const headW = Math.max(17, 7.4 * scale)
        const headH = Math.max(15, 6.6 * scale)
        const activePulse = ch.isActive ? 0.35 + 0.18 * Math.sin(Date.now() / 300 + ch.id) : 0

        c.save()
        c.globalAlpha = 0.34
        c.fillStyle = '#000'
        c.beginPath()
        c.ellipse(x, y + bodyH * 0.34, bodyW * 0.56, bodyH * 0.13, 0, 0, Math.PI * 2)
        c.fill()
        c.restore()

        if (ch.isActive) {
          c.save()
          c.globalAlpha = activePulse
          c.strokeStyle = ch.isSubagent ? '#fb7185' : '#67e8f9'
          c.lineWidth = Math.max(1, Math.round(scale))
          c.beginPath()
          c.ellipse(x, y + bodyH * 0.34, bodyW * 0.72, bodyH * 0.20, 0, 0, Math.PI * 2)
          c.stroke()
          c.restore()
        }

        c.save()
        c.translate(x, y)
        c.fillStyle = '#050812'
        c.fillRect(Math.round(-bodyW * 0.34), Math.round(-bodyH * 0.12), Math.round(bodyW * 0.25), Math.round(bodyH * 0.22))
        c.fillRect(Math.round(bodyW * 0.10), Math.round(-bodyH * 0.12), Math.round(bodyW * 0.25), Math.round(bodyH * 0.22))

        c.fillStyle = '#0f172a'
        roundRect(c, -bodyW / 2, -bodyH * 0.78, bodyW, bodyH * 0.70, Math.max(2, 1.2 * unit))
        c.fill()
        c.fillStyle = accent
        c.fillRect(Math.round(-bodyW * 0.34), Math.round(-bodyH * 0.58), Math.round(bodyW * 0.68), Math.max(2, Math.round(unit)))
        c.fillStyle = '#1e293b'
        c.fillRect(Math.round(-bodyW * 0.42), Math.round(-bodyH * 0.40), Math.round(bodyW * 0.84), Math.round(bodyH * 0.18))
        c.fillStyle = '#d7a77b'
        roundRect(c, -headW / 2, -bodyH - headH * 0.72, headW, headH, Math.max(2, 1.6 * unit))
        c.fill()

        c.fillStyle = hair
        c.fillRect(Math.round(-headW * 0.56), Math.round(-bodyH - headH * 0.78), Math.round(headW * 1.05), Math.round(headH * 0.32))
        c.fillRect(Math.round(-headW * 0.62), Math.round(-bodyH - headH * 0.52), Math.round(headW * 0.24), Math.round(headH * 0.36))
        c.fillRect(Math.round(headW * 0.32), Math.round(-bodyH - headH * 0.54), Math.round(headW * 0.24), Math.round(headH * 0.30))

        c.fillStyle = '#0b1020'
        c.fillRect(Math.round(-headW * 0.22), Math.round(-bodyH - headH * 0.34), Math.max(2, Math.round(unit)), Math.max(2, Math.round(unit)))
        c.fillRect(Math.round(headW * 0.16), Math.round(-bodyH - headH * 0.34), Math.max(2, Math.round(unit)), Math.max(2, Math.round(unit)))
        c.fillStyle = '#f8fafc'
        c.fillRect(Math.round(-headW * 0.24), Math.round(-bodyH - headH * 0.36), Math.max(1, Math.round(unit * 0.55)), Math.max(1, Math.round(unit * 0.55)))

        c.fillStyle = '#111827'
        c.fillRect(Math.round(-bodyW * 0.58), Math.round(-bodyH * 0.62), Math.round(bodyW * 0.18), Math.round(bodyH * 0.42))
        c.fillRect(Math.round(bodyW * 0.40), Math.round(-bodyH * 0.62), Math.round(bodyW * 0.18), Math.round(bodyH * 0.42))
        c.fillStyle = accent
        c.fillRect(Math.round(-bodyW * 0.62), Math.round(-bodyH * 0.34), Math.max(2, Math.round(unit)), Math.max(2, Math.round(unit)))

        if (isSelected || isHovered) {
          c.strokeStyle = isSelected ? '#ffffff' : 'rgba(255,255,255,0.6)'
          c.lineWidth = Math.max(2, Math.round(scale))
          roundRect(c, -bodyW / 2 - scale * 2, -bodyH - headH - scale * 2, bodyW + scale * 4, bodyH + headH + scale * 2, Math.max(3, 2 * scale))
          c.stroke()
        }

        c.restore()

        if (ch.label) {
          c.save()
          const fontSize = Math.max(10, Math.round(4.3 * zoom))
          c.font = `bold ${fontSize}px sans-serif`
          c.textAlign = 'center'
          c.textBaseline = 'bottom'
          c.fillStyle = 'rgba(4,10,18,0.82)'
          const labelW = c.measureText(ch.label).width + 8 * zoom
          roundRect(c, x - labelW / 2, y - bodyH - headH * 1.15 - fontSize, labelW, fontSize + 5 * zoom, 4 * zoom)
          c.fill()
          c.fillStyle = ch.isSubagent ? '#fecaca' : '#bbf7d0'
          c.fillText(ch.label, x, y - bodyH - headH * 1.15 - 2 * zoom)
          c.restore()
        }
      },
    })
  }

  drawables.sort((a, b) => a.zY - b.zY)
  for (const drawable of drawables) drawable.draw(ctx)
}

interface ReferenceOccluderDraw {
  zY: number
  occluders: MapOccluder[]
}

function renderHospitalWorkflowCouriers(
  drawables: ZDrawable[],
  occluderDraws: ReferenceOccluderDraw[],
  couriers: HospitalWorkflowCourier[],
  spritesById: Map<string, ReferenceAgentSpriteSet>,
  fallbackSprite: ReferenceAgentSpriteSet | undefined,
  theme: OfficeTheme | undefined,
  referenceBaseImage: HTMLImageElement | undefined,
  offsetX: number,
  offsetY: number,
  referenceImageScale: number,
  referenceImageScaleY: number,
  referenceSourceX: number,
  referenceSourceY: number,
  zoom: number,
): void {
  if (couriers.length === 0 || !fallbackSprite) return
  for (const courier of couriers) {
    const spriteSet = spritesById.get(courier.spriteId) ?? fallbackSprite
    const isWalking = courier.path.length > 0
    const sideWalkFrames = spriteSet.walkSideFrames?.filter(Boolean) ?? []
    const frontWalkFrames = spriteSet.walkFrontFrames?.filter(Boolean) ?? []
    const backWalkFrames = spriteSet.walkBackFrames?.filter(Boolean) ?? []
    const sideActionFrame = getPatternFrame(courier.walkAnimationPhase, [0, 1, 2], sideWalkFrames.length)
    const frontActionFrame = getDistanceCycleFrame(courier.walkAnimationPhase, frontWalkFrames.length)
    const backActionFrame = getDistanceCycleFrame(courier.walkAnimationPhase, backWalkFrames.length)
    const sprite = courier.dir === Direction.UP
      ? backWalkFrames[backActionFrame % Math.max(1, backWalkFrames.length)] ?? spriteSet.walkBack ?? spriteSet.back
      : courier.dir === Direction.LEFT || courier.dir === Direction.RIGHT
        ? (isWalking ? sideWalkFrames[sideActionFrame % Math.max(1, sideWalkFrames.length)] : undefined) ?? spriteSet.walkSide ?? spriteSet.side
        : frontWalkFrames[frontActionFrame % Math.max(1, frontWalkFrames.length)] ?? spriteSet.walkFront ?? spriteSet.front
    const sideSpriteFacing = theme?.referenceAgentSideFacing?.[spriteSet.id] ?? 'left'
    const shouldFlip = courier.dir === Direction.LEFT || courier.dir === Direction.RIGHT
      ? sideSpriteFacing === 'right'
        ? courier.dir === Direction.LEFT
        : courier.dir === Direction.RIGHT
      : false
    const x = offsetX + (courier.x - referenceSourceX) * referenceImageScale
    const y = offsetY + (courier.y - referenceSourceY) * referenceImageScaleY
    const targetHeight = Math.max(68, zoom * 1.75) * getReferenceAgentVisualScale(spriteSet.id) * HOSPITAL_WORKFLOW_COURIER_RENDER_SCALE
    const spriteBounds = getReferenceSpriteBounds(sprite)
    const scale = targetHeight / Math.max(1, spriteBounds.height)
    const w = sprite.naturalWidth * scale
    const h = sprite.naturalHeight * scale
    const opaqueW = spriteBounds.width * scale
    const opaqueH = spriteBounds.height * scale
    const opaqueFootBottomOffset = (sprite.naturalHeight - 1 - spriteBounds.maxY) * scale
    if (theme?.mapDefinition && referenceBaseImage) {
      const characterBounds = {
        minX: courier.x - (opaqueW / referenceImageScale) * 0.5,
        maxX: courier.x + (opaqueW / referenceImageScale) * 0.5,
        minY: courier.y - opaqueH / referenceImageScaleY,
        maxY: courier.y,
      }
      const occluders = getOccludersForCharacterBounds(theme.mapDefinition, { x: courier.x, y: courier.y }, characterBounds)
      if (occluders.length > 0) {
        occluderDraws.push({
          zY: Math.max(courier.y + 0.001, ...occluders.map((occluder) => getPolygonBottomY(occluder))),
          occluders,
        })
      }
    }
    drawables.push({
      zY: courier.y - 0.01,
      draw: (c) => {
        c.save()
        c.globalAlpha = courier.state === 'collecting' ? 0.78 : 0.94
        c.fillStyle = '#000'
        c.beginPath()
        c.ellipse(x, y - Math.max(2, opaqueH * 0.014), Math.max(5, opaqueW * 0.14), Math.max(2, opaqueH * 0.012), 0, 0, Math.PI * 2)
        c.fill()
        const drawY = y - h + opaqueFootBottomOffset + scale
        if (shouldFlip) {
          c.translate(x, y)
          c.scale(-1, 1)
          c.drawImage(sprite, -w / 2, drawY - y, w, h)
        } else {
          c.drawImage(sprite, x - w / 2, drawY, w, h)
        }
        c.restore()
      },
    })
    if (courier.bubbleText && courier.bubbleTimer > 0) {
      drawables.push({
        zY: courier.y + 0.08,
        draw: (c) => {
          c.save()
          const alpha = Math.min(1, courier.bubbleTimer / 0.5)
          c.globalAlpha = alpha
          const fontSize = Math.max(10, Math.round(3.7 * zoom))
          c.font = `bold ${fontSize}px sans-serif`
          c.textAlign = 'center'
          c.textBaseline = 'bottom'
          const textW = c.measureText(courier.bubbleText!).width
          const padX = 5 * zoom
          const padY = 2 * zoom
          const bubbleX = x - textW / 2 - padX
          const bubbleY = y - opaqueH - HOSPITAL_WORKFLOW_BUBBLE_GAP_PX * zoom
          c.fillStyle = courier.source === 'real' ? 'rgba(8,47,73,0.88)' : 'rgba(12,18,28,0.78)'
          roundRect(c, bubbleX, bubbleY - fontSize - padY, textW + padX * 2, fontSize + padY * 2 + 2 * zoom, 5 * zoom)
          c.fill()
          c.fillStyle = courier.source === 'real' ? '#bae6fd' : '#d1fae5'
          c.fillText(courier.bubbleText!, x, bubbleY)
          c.restore()
        },
      })
    }
  }
}

function renderReferenceSpriteAgents(
  ctx: CanvasRenderingContext2D,
  characters: Character[],
  hospitalWorkflowCouriers: HospitalWorkflowCourier[],
  sprites: ReferenceAgentSpriteSet[],
  theme: OfficeTheme | undefined,
  referenceBaseImage: HTMLImageElement | undefined,
  offsetX: number,
  offsetY: number,
  referenceWidth: number,
  referenceHeight: number,
  zoom: number,
  referenceImageScale: number,
  referenceImageScaleY: number,
  referenceSourceX: number,
  referenceSourceY: number,
  selectedAgentId: number | null,
  hoveredAgentId: number | null,
): void {
  if (sprites.length === 0) {
    renderChibiAgents(ctx, characters, offsetX, offsetY, zoom, selectedAgentId, hoveredAgentId)
    return
  }

  const drawables: ZDrawable[] = []
  const occluderDraws: ReferenceOccluderDraw[] = []
  const spritesById = new Map(sprites.map(sprite => [sprite.id, sprite]))
  const spriteOrder = [
    'agent-main-blue',
    'agent-info-black',
    'agent-research-black',
    'agent-lounge-blue',
    'agent-delivery-purple',
    'agent-delivery-blond',
    'agent-build-mech',
    'agent-infra-operator',
    'agent-frontdesk',
  ]
  for (const ch of characters) {
    if (ch.isLobster || ch.isCat) continue
    let spriteSet = ch.agentProfileId
      ? spritesById.get(ch.agentProfileId) ?? sprites[0]
      : spritesById.get(spriteOrder[Math.abs(ch.palette + ch.id) % spriteOrder.length]) ?? sprites[0]
      const roleSprite = resolveThemeAgentSpriteId({
        label: ch.label,
        agentProfileId: ch.agentProfileId,
        agentRoleKey: ch.agentRoleKey,
        systemRoleType: ch.systemRoleType,
        theme,
      })
    if (roleSprite) spriteSet = spritesById.get(roleSprite) ?? spriteSet

    const isWalking = ch.path.length > 0 || !!ch.mapPath?.length || !!ch.navigationPath?.length || ch.moveProgress > 0.02
    const isReferenceImageAgent = ch.coordinateSpace === 'reference-image'
    const nextStep = ch.path[0]
    const referencePath = ch.mapPath ?? ch.navigationPath
    const nextNavStep = referencePath?.[0]
    const pathDisplayDir = nextStep
      ? nextStep.col > ch.tileCol
        ? Direction.RIGHT
        : nextStep.col < ch.tileCol
          ? Direction.LEFT
          : nextStep.row > ch.tileRow
            ? Direction.DOWN
            : Direction.UP
      : nextNavStep
        ? Math.abs(nextNavStep.x - ch.x) >= Math.abs(nextNavStep.y - ch.y)
          ? nextNavStep.x >= ch.x ? Direction.RIGHT : Direction.LEFT
          : nextNavStep.y >= ch.y ? Direction.DOWN : Direction.UP
      : ch.dir
    const displayDir = isReferenceImageAgent && isWalking ? ch.dir : pathDisplayDir
    const walkAnimationPhase = ch.walkAnimationPhase ?? ch.moveProgress
    const actionFrame = isWalking
      ? isReferenceImageAgent
        ? getDistanceCycleFrame(walkAnimationPhase, 4)
        : ch.frame
      : 0
    const sideWalkFrames = spriteSet.walkSideFrames?.filter(Boolean) ?? []
    const frontWalkFrames = spriteSet.walkFrontFrames?.filter(Boolean) ?? []
    const backWalkFrames = spriteSet.walkBackFrames?.filter(Boolean) ?? []
    const frontActionFrame = isWalking && isReferenceImageAgent ? getDistanceCycleFrame(walkAnimationPhase, frontWalkFrames.length) : actionFrame
    const backActionFrame = isWalking && isReferenceImageAgent ? getDistanceCycleFrame(walkAnimationPhase, backWalkFrames.length) : actionFrame
    const sideActionFrame = isWalking && isReferenceImageAgent
      ? getPatternFrame(walkAnimationPhase, [0, 1, 2], sideWalkFrames.length)
      : actionFrame
    const useStrideFrame = isWalking && actionFrame % 2 === 0
    const useSideStepFrame = isWalking && isReferenceImageAgent && sideWalkFrames.length > 0
    const seated = ch.state === CharacterState.TYPE && (ch.visualMode === 'seated' || ch.visualMode === 'desk')
    const working = ch.state === CharacterState.TYPE && ch.isActive && !isWalking && !seated && !!spriteSet.working
    const sprite = working
      ? spriteSet.working!
      : seated
      ? displayDir === Direction.UP
        ? spriteSet.seatedBack ?? spriteSet.back
        : displayDir === Direction.LEFT || displayDir === Direction.RIGHT
          ? spriteSet.seatedSide ?? spriteSet.side
          : spriteSet.seatedFront ?? spriteSet.front
      : displayDir === Direction.UP
        ? (isReferenceImageAgent
          ? backWalkFrames[backActionFrame % Math.max(1, backWalkFrames.length)] ?? spriteSet.walkBack ?? spriteSet.back
          : (useStrideFrame ? spriteSet.walkBack : undefined) ?? spriteSet.back)
        : displayDir === Direction.LEFT || displayDir === Direction.RIGHT
          ? (isReferenceImageAgent
            ? (useSideStepFrame ? sideWalkFrames[sideActionFrame % sideWalkFrames.length] : undefined) ?? spriteSet.walkSide ?? spriteSet.side
            : (useStrideFrame ? spriteSet.walkSide : undefined)) ?? spriteSet.side
          : displayDir === Direction.DOWN
            ? (isReferenceImageAgent
              ? frontWalkFrames[frontActionFrame % Math.max(1, frontWalkFrames.length)] ?? spriteSet.walkFront ?? spriteSet.front
              : (useStrideFrame ? spriteSet.walkFront : undefined) ?? spriteSet.front)
            : (useStrideFrame ? spriteSet.walkFront : undefined) ?? spriteSet.front
    const isHospitalReferenceAgent = isReferenceImageAgent && spriteSet.id.startsWith('hospital-')
    const sideSpriteFacing = theme?.referenceAgentSideFacing?.[spriteSet.id] ?? 'left'
    const shouldFlip = sideSpriteFacing === 'right'
      ? displayDir === Direction.LEFT
      : displayDir === Direction.RIGHT
    const visualX = ch.x + (ch.visualOffsetX ?? 0)
    const visualY = ch.y + (ch.visualOffsetY ?? 0)
    const coordScale = isReferenceImageAgent ? referenceImageScale : zoom
    const coordScaleY = isReferenceImageAgent ? referenceImageScaleY : zoom
    const x = offsetX + (isReferenceImageAgent ? visualX - referenceSourceX : visualX) * coordScale
    const stepPhase = isWalking ? Math.sin((ch.frame + ch.moveProgress) * Math.PI) : 0
    const footLift = isReferenceImageAgent ? 0 : Math.max(0, stepPhase) * 1.8
    const y = offsetY + (isReferenceImageAgent ? visualY - referenceSourceY : visualY) * coordScaleY - footLift
    const referenceRoleScale = isReferenceImageAgent ? getReferenceAgentVisualScale(spriteSet.id) : 1
    const targetHeight = Math.max(88, zoom * 2.05) * referenceRoleScale * (isHospitalReferenceAgent ? HOSPITAL_REFERENCE_AGENT_RENDER_SCALE : 1) * (seated ? 0.94 : 1)
    const spriteBounds: ReferenceSpriteBounds = isReferenceImageAgent
      ? isWalking
        ? getReferenceSpriteSetWalkBounds(spriteSet)
        : getReferenceSpriteBounds(sprite)
      : { width: sprite.naturalWidth, height: sprite.naturalHeight, minX: 0, minY: 0, maxX: sprite.naturalWidth - 1, maxY: sprite.naturalHeight - 1 }
    const spriteOpaqueBounds = isReferenceImageAgent ? getReferenceSpriteBounds(sprite) : spriteBounds
    const scale = targetHeight / Math.max(1, spriteBounds.height)
    const w = sprite.naturalWidth * scale
    const h = sprite.naturalHeight * scale * (isWalking && !isReferenceImageAgent ? 1 + Math.max(0, stepPhase) * 0.012 : 1)
    const opaqueW = spriteOpaqueBounds.width * scale
    const opaqueH = spriteOpaqueBounds.height * scale
    const spriteOpaqueBottomOffset = isReferenceImageAgent
      ? (sprite.naturalHeight - 1 - spriteOpaqueBounds.maxY) * scale
      : 0
    const opaqueFootBottomOffset = isReferenceImageAgent ? spriteOpaqueBottomOffset : 0
    const spriteOpaqueTopOffset = isReferenceImageAgent ? spriteOpaqueBounds.minY * scale : 0
    const hospitalFootContactOffset = isHospitalReferenceAgent ? 0 : Math.max(2, opaqueH * 0.030)
    const footContactY = isReferenceImageAgent ? y + hospitalFootContactOffset : y
    const isSelected = selectedAgentId !== null && ch.id === selectedAgentId
    const isHovered = hoveredAgentId !== null && ch.id === hoveredAgentId
    if (isReferenceImageAgent && theme?.mapDefinition && referenceBaseImage) {
      const characterBounds = {
        minX: ch.x - (opaqueW / coordScale) * 0.5,
        maxX: ch.x + (opaqueW / coordScale) * 0.5,
        minY: ch.y - opaqueH / coordScaleY,
        maxY: ch.y,
      }
      const occluders = getOccludersForCharacterBounds(theme.mapDefinition, { x: ch.x, y: ch.y }, characterBounds)
      if (occluders.length > 0) {
        occluderDraws.push({
          zY: Math.max(ch.y + 0.001, ...occluders.map((occluder) => getPolygonBottomY(occluder))),
          occluders,
        })
      }
    }
    drawables.push({
      zY: ch.y,
      draw: (c) => {
        c.save()
        c.globalAlpha = 0.34
        c.fillStyle = '#000'
        c.beginPath()
        const shadowStride = isReferenceImageAgent ? 0 : Math.max(0, stepPhase)
        const shadowW = isReferenceImageAgent ? opaqueW : w
        const shadowH = isReferenceImageAgent ? opaqueH : h
        const referenceShadowRadiusX = Math.max(6, shadowW * 0.16)
        const referenceShadowRadiusY = Math.max(2, shadowH * 0.014)
        const referenceShadowTopY = footContactY - referenceShadowRadiusY * 1.15
        const referenceShadowCenterY = referenceShadowTopY + referenceShadowRadiusY
        const shadowCenterY = isReferenceImageAgent ? referenceShadowCenterY : y + shadowH * 0.025
        const shadowRadiusX = isReferenceImageAgent ? referenceShadowRadiusX : shadowW * (0.30 + shadowStride * 0.012)
        const shadowRadiusY = isReferenceImageAgent ? referenceShadowRadiusY : shadowH * (0.055 - shadowStride * 0.003)
        c.ellipse(x, shadowCenterY, shadowRadiusX, shadowRadiusY, 0, 0, Math.PI * 2)
        c.fill()
        c.restore()

        const drawSpriteImage = (image: HTMLImageElement, imageW: number, imageH: number) => {
          const drawY = isReferenceImageAgent
            ? footContactY - imageH + opaqueFootBottomOffset + scale
            : y - imageH
          if (shouldFlip) {
            c.save()
            c.translate(isReferenceImageAgent ? x : Math.round(x), isReferenceImageAgent ? y : Math.round(y))
            c.scale(-1, 1)
            c.drawImage(
              image,
              isReferenceImageAgent ? -imageW / 2 : Math.round(-imageW / 2),
              isReferenceImageAgent ? drawY - y : Math.round(-imageH),
              isReferenceImageAgent ? imageW : Math.round(imageW),
              isReferenceImageAgent ? imageH : Math.round(imageH),
            )
            c.restore()
          } else {
            c.drawImage(
              image,
              isReferenceImageAgent ? x - imageW / 2 : Math.round(x - imageW / 2),
              isReferenceImageAgent ? drawY : Math.round(y - imageH),
              isReferenceImageAgent ? imageW : Math.round(imageW),
              isReferenceImageAgent ? imageH : Math.round(imageH),
            )
          }
        }
        drawSpriteImage(sprite, w, h)
        const overlaySide = displayDir === Direction.LEFT ? -1 : 1
        const overlayAnchorX = x + overlaySide * opaqueW * 0.24
        const overlayAnchorY = footContactY - opaqueH * (seated ? 0.46 : 0.56)
        renderInteractionOverlay(c, ch, overlayAnchorX, overlayAnchorY, coordScale)

        if (isSelected || isHovered) {
          c.save()
          c.strokeStyle = isSelected ? '#ffffff' : 'rgba(255,255,255,0.62)'
          c.lineWidth = Math.max(1, Math.round(zoom))
          const outlineW = isReferenceImageAgent ? opaqueW : w
          const outlineH = isReferenceImageAgent ? opaqueH : h
          roundRect(c, x - outlineW * 0.44, y - outlineH * 0.98, outlineW * 0.88, outlineH * 0.88, Math.max(3, zoom * 2))
          c.stroke()
          c.restore()
        }

        if (ch.label) {
          c.save()
          const fontSize = Math.max(10, Math.round(4.2 * zoom))
          c.font = `bold ${fontSize}px sans-serif`
          c.textAlign = 'center'
          c.textBaseline = 'bottom'
          const labelW = c.measureText(ch.label).width + 8 * zoom
          const labelGap = isHospitalReferenceAgent
            ? HOSPITAL_REFERENCE_LABEL_GAP_PX * zoom
            : isReferenceImageAgent
              ? Math.max(8, 5 * coordScale)
              : 2 * zoom
          const labelTopY = isHospitalReferenceAgent
            ? footContactY - opaqueH - HOSPITAL_REFERENCE_LABEL_GAP_PX * zoom
            : isReferenceImageAgent
              ? y - opaqueH - spriteOpaqueTopOffset - labelGap
              : y - h - labelGap
          const labelY = labelTopY
          c.fillStyle = 'rgba(4,10,18,0.82)'
          roundRect(c, x - labelW / 2, labelY - fontSize, labelW, fontSize + 5 * zoom, 4 * zoom)
          c.fill()
          c.fillStyle = ch.isSubagent ? '#fecaca' : '#bbf7d0'
          c.fillText(ch.label, x, labelY)
          c.restore()
        }
      },
    })
  }

  renderHospitalWorkflowCouriers(
    drawables,
    occluderDraws,
    hospitalWorkflowCouriers,
    spritesById,
    sprites[0],
    theme,
    referenceBaseImage,
    offsetX,
    offsetY,
    referenceImageScale,
    referenceImageScaleY,
    referenceSourceX,
    referenceSourceY,
    zoom,
  )

  if (referenceBaseImage) {
    for (const occluderDraw of occluderDraws) {
      drawables.push({
        zY: occluderDraw.zY,
        draw: (c) => renderReferenceOccluderMasks(c, referenceBaseImage, occluderDraw.occluders, {
          offsetX,
          offsetY,
          width: referenceWidth,
          height: referenceHeight,
          scale: zoom,
          scaleX: referenceImageScale,
          scaleY: referenceImageScaleY,
          sourceX: referenceSourceX,
          sourceY: referenceSourceY,
        }),
      })
    }
  }

  drawables.sort((a, b) => a.zY - b.zY)
  for (const drawable of drawables) drawable.draw(ctx)
}

export function renderTileGrid(
  ctx: CanvasRenderingContext2D,
  tileMap: TileTypeVal[][],
  offsetX: number,
  offsetY: number,
  zoom: number,
  tileColors?: Array<FloorColor | null>,
  cols?: number,
): void {
  const s = TILE_SIZE * zoom
  const useSpriteFloors = hasFloorSprites()
  const tmRows = tileMap.length
  const tmCols = tmRows > 0 ? tileMap[0].length : 0
  const layoutCols = cols ?? tmCols
  const isBaseLayout = layoutCols >= 29 && tmRows >= 21
  const GRID_STEP = 3 // Draw grid lines every N tiles

  for (let r = 0; r < tmRows; r++) {
    for (let c = 0; c < tmCols; c++) {
      const tile = tileMap[r][c]
      if (tile === TileType.VOID) continue

      if (tile === TileType.WALL) {
        const colorIdx = r * layoutCols + c
        const wallColor = tileColors?.[colorIdx]
        ctx.fillStyle = wallColor ? wallColorToHex(wallColor) : WALL_COLOR
        ctx.fillRect(offsetX + c * s, offsetY + r * s, s, s)
        continue
      }

      if (!useSpriteFloors) {
        ctx.fillStyle = FALLBACK_FLOOR_COLOR
        ctx.fillRect(offsetX + c * s, offsetY + r * s, s, s)
        continue
      }

      // Floor tile: use fillRect with colorized color (no seams)
      const colorIdx = r * layoutCols + c
      const color = tileColors?.[colorIdx] ?? { h: 0, s: 0, b: 0, c: 0 }
      const sprite = getColorizedFloorSprite(tile, color)
      const fillColor = sprite[0]?.[0] || FALLBACK_FLOOR_COLOR
      ctx.fillStyle = fillColor
      ctx.fillRect(offsetX + c * s, offsetY + r * s, s, s)
    }
  }

  if (isBaseLayout) return

  // Subtle grid lines at half-tile intervals (ceramic tile effect)
  ctx.save()
  ctx.strokeStyle = 'rgba(0,0,0,0.06)'
  ctx.lineWidth = 2
  const halfS = s / 2

  // Vertical lines — all solid
  ctx.beginPath()
  for (let c = 0; c <= tmCols * 2; c++) {
    const x = Math.round(offsetX + c * halfS) + 0.5
    ctx.moveTo(x, offsetY)
    ctx.lineTo(x, offsetY + tmRows * s)
  }
  ctx.stroke()

  // Horizontal lines — alternate solid and dashed
  for (let r = 0; r <= tmRows * 2; r++) {
    const y = Math.round(offsetY + r * halfS) + 0.5
    ctx.beginPath()
    if (r % 2 === 1) {
      ctx.setLineDash([3, 6])
    } else {
      ctx.setLineDash([])
    }
    ctx.moveTo(offsetX, y)
    ctx.lineTo(offsetX + tmCols * s, y)
    ctx.stroke()
  }

  ctx.setLineDash([])
  ctx.restore()

}

interface ZDrawable {
  zY: number
  draw: (ctx: CanvasRenderingContext2D) => void
}

export function renderScene(
  ctx: CanvasRenderingContext2D,
  furniture: FurnitureInstance[],
  characters: Character[],
  offsetX: number,
  offsetY: number,
  zoom: number,
  selectedAgentId: number | null,
  hoveredAgentId: number | null,
  contributions?: ContributionData,
  photograph?: HTMLImageElement,
  gatewayHealthy?: boolean,
): void {
  const drawables: ZDrawable[] = []
  const laptopSizeScale = 0.7
  const laptopXTiltRad = (50 * Math.PI) / 180
  const laptopUpwardSpinRad = -Math.PI / 12
  const laptopTiltScaleY = Math.max(0.22, Math.abs(Math.cos(laptopXTiltRad)))
  const laptopTiltSkewX = -Math.sin(laptopXTiltRad) * 0.35
  const visibleSubagentStoolIds = new Set<string>()
  for (const ch of characters) {
    if (!ch.isSubagent || ch.state !== CharacterState.TYPE || !ch.seatId) continue
    if (!ch.seatId.startsWith('stool-r')) continue
    if (ch.matrixEffect === 'despawn') continue
    visibleSubagentStoolIds.add(ch.seatId)
  }

  // Wall decorations as z-sorted drawables (zY just above row 0 walls so they render on top of walls but below characters)
  const wallDecoZY = TILE_SIZE + 0.5
  void contributions
  drawables.push({ zY: wallDecoZY, draw: () => {
    renderWallHangingDecor(ctx, offsetX, offsetY, zoom)
  }})
  if (photograph) {
    drawables.push({ zY: wallDecoZY, draw: () => {
      renderPhotograph(ctx, photograph, offsetX, offsetY, zoom)
    }})
  }

  // Furniture
  for (const f of furniture) {
    if (f.uid?.startsWith('stool-r') && !visibleSubagentStoolIds.has(f.uid)) {
      continue
    }
    const fx = offsetX + f.x * zoom
    const fy = offsetY + f.y * zoom
    if (f.emoji) {
      const emojiSize = TILE_SIZE * zoom
      const emojiX = fx + emojiSize / 2
      const emojiY = fy + emojiSize * 0.8
      drawables.push({
        zY: f.zY,
        draw: (c) => {
          const scale = f.emojiScale ?? 1
          c.font = `${emojiSize * 0.7 * scale}px serif`
          c.textAlign = 'center'
          c.textBaseline = 'middle'
          if (f.rotation) {
            c.save()
            c.translate(emojiX, emojiY)
            c.rotate((f.rotation * Math.PI) / 180)
            c.fillText(f.emoji!, 0, 0)
            c.restore()
          } else {
            c.fillText(f.emoji!, emojiX, emojiY)
          }

          // Camera flash effect: brief white burst every 10 seconds
          if (f.emoji === '📷') {
            const flashCycle = (Date.now() % 10000) / 10000
            if (flashCycle < 0.03) {
              const flashAlpha = 1 - flashCycle / 0.03
              const flashR = emojiSize * 1.5
              const grad = c.createRadialGradient(emojiX, emojiY, 0, emojiX, emojiY, flashR)
              grad.addColorStop(0, `rgba(255,255,255,${flashAlpha * 0.9})`)
              grad.addColorStop(0.3, `rgba(255,255,200,${flashAlpha * 0.5})`)
              grad.addColorStop(1, `rgba(255,255,200,0)`)
              c.fillStyle = grad
              c.fillRect(emojiX - flashR, emojiY - flashR, flashR * 2, flashR * 2)
            }
          }
        },
      })
    } else {
      const cached = getCachedSprite(f.sprite, zoom)
      drawables.push({
        zY: f.zY,
        draw: (c) => {
          c.save()
          c.globalAlpha = 0.22
          c.fillStyle = '#000'
          c.beginPath()
          c.ellipse(
            Math.round(fx + cached.width * 0.5),
            Math.round(fy + cached.height * 0.92),
            Math.max(4, cached.width * 0.34),
            Math.max(2, cached.height * 0.08),
            0,
            0,
            Math.PI * 2,
          )
          c.fill()
          c.restore()
          c.drawImage(cached, fx, fy)
        },
      })

      // Server alarm beacon (top of the server rack in the lounge left wall).
      if (f.uid === 'server-b-left') {
        const healthy = gatewayHealthy !== false
        const now = Date.now()
        const healthyPulse = (Math.sin(now / 900) + 1) / 2
        const unhealthyPulse = (Math.sin(now / 120) + 1) / 2
        const blinkAlpha = healthy
          ? (0.55 + healthyPulse * 0.4) // slow breathing blink
          : (0.15 + unhealthyPulse * 0.85) // fast urgent blink
        drawables.push({
          zY: f.zY + 0.15,
          draw: (c) => {
            const lampX = Math.round(fx + 15 * zoom)
            const lampTopY = Math.round(fy + 1 * zoom)
            const lampW = Math.max(3, Math.round(3.6 * zoom))
            const lampH = Math.max(2, Math.round(2.2 * zoom))
            const stemW = Math.max(1, Math.round(1.1 * zoom))
            const stemH = Math.max(1, Math.round(1.4 * zoom))
            const baseW = Math.max(2, Math.round(2.6 * zoom))
            const baseH = Math.max(1, Math.round(1.1 * zoom))
            const lampLeft = Math.round(lampX - lampW / 2)
            const stemLeft = Math.round(lampX - stemW / 2)
            const stemTop = lampTopY + lampH
            const baseLeft = Math.round(lampX - baseW / 2)
            const baseTop = stemTop + stemH
            c.save()
            c.globalAlpha = blinkAlpha
            // Lamp cover (pixel warning light, not a sphere)
            c.fillStyle = '#2B2F45'
            c.fillRect(lampLeft - 1, lampTopY - 1, lampW + 2, lampH + 2)
            c.fillStyle = healthy ? '#63E46F' : '#F25F5C'
            c.fillRect(lampLeft, lampTopY, lampW, lampH)
            // Lamp stem + base
            c.fillStyle = '#3A425E'
            c.fillRect(stemLeft, stemTop, stemW, stemH)
            c.fillRect(baseLeft, baseTop, baseW, baseH)
            // Pixel glow bands to keep a lamp-like look (avoid spherical aura)
            const glowOuter = Math.max(8, Math.round(8.4 * zoom))
            const glowMid = Math.max(5, Math.round(5.8 * zoom))
            const glowInner = Math.max(3, Math.round(3.4 * zoom))
            c.fillStyle = healthy ? 'rgba(99,228,111,0.14)' : 'rgba(242,95,92,0.2)'
            c.fillRect(lampX - glowOuter, lampTopY - glowOuter, glowOuter * 2, glowOuter * 2)
            c.fillStyle = healthy ? 'rgba(99,228,111,0.2)' : 'rgba(242,95,92,0.28)'
            c.fillRect(lampX - glowMid, lampTopY - glowMid, glowMid * 2, glowMid * 2)
            c.fillStyle = healthy ? 'rgba(99,228,111,0.28)' : 'rgba(242,95,92,0.35)'
            c.fillRect(lampX - glowInner, lampTopY - glowInner, glowInner * 2, glowInner * 2)
            c.restore()
          },
        })
      }
    }
  }

  // Characters
  for (const ch of characters) {
    const charZY = ch.y + TILE_SIZE / 2 + CHARACTER_Z_SORT_OFFSET

    // Subagent temporary laptop: place it in front of the character using
    // live world coordinates, so it stays aligned with seated offsets.
    if (ch.isSubagent && ch.state === CharacterState.TYPE && ch.seatId) {
      let dx = 0
      let dy = 0
      if (ch.dir === Direction.LEFT) dx = -1
      else if (ch.dir === Direction.RIGHT) dx = 1
      else if (ch.dir === Direction.UP) dy = -1
      else dy = 1

      const forwardOffsetPx = TILE_SIZE * 0.62
      const sittingOffset = ch.state === CharacterState.TYPE ? CHARACTER_SITTING_OFFSET_PX : 0
      const laptopWorldX = ch.x + dx * forwardOffsetPx
      const laptopWorldY = ch.y + sittingOffset + dy * forwardOffsetPx - 5 - TILE_SIZE / 8
      const laptopX = offsetX + laptopWorldX * zoom
      const laptopY = offsetY + laptopWorldY * zoom
      const laptopFacing =
        ch.dir === Direction.LEFT ? Direction.RIGHT :
        ch.dir === Direction.RIGHT ? Direction.LEFT :
        ch.dir === Direction.UP ? Direction.DOWN :
        Direction.UP
      const laptopRotation =
        laptopFacing === Direction.DOWN ? 0 :
        laptopFacing === Direction.LEFT ? 90 :
        laptopFacing === Direction.UP ? 180 : 270
      const laptopZY = laptopWorldY + TILE_SIZE * 0.45

      drawables.push({
        zY: laptopZY,
        draw: (c) => {
          const emojiSize = TILE_SIZE * zoom * laptopSizeScale
          c.save()
          c.translate(Math.round(laptopX), Math.round(laptopY))
          c.rotate((laptopRotation * Math.PI) / 180)
          // Composite transform: X-axis tilt + extra upward spin around laptop center.
          c.rotate(laptopUpwardSpinRad)
          c.transform(1, 0, laptopTiltSkewX, laptopTiltScaleY, 0, 0)
          c.font = `${emojiSize}px serif`
          c.textAlign = 'center'
          c.textBaseline = 'middle'
          c.fillText('💻', 0, 0)
          c.restore()
        },
      })
    }

    if (ch.isLobster) {
      const lobsterX = Math.round(offsetX + ch.x * zoom)
      const lobsterY = Math.round(offsetY + ch.y * zoom + 2 * zoom)
      const lobsterAngle =
        ch.dir === Direction.RIGHT ? Math.PI / 2 :
        ch.dir === Direction.DOWN ? Math.PI :
        ch.dir === Direction.LEFT ? -Math.PI / 2 :
        0
      if (ch.lobsterBubbles.length > 0) {
        const bubbles = ch.lobsterBubbles
        drawables.push({
          zY: charZY - 0.05,
          draw: (c) => {
            c.save()
            c.textAlign = 'center'
            c.textBaseline = 'middle'
            c.font = `${Math.max(10, Math.round(6 * zoom))}px serif`
            for (const b of bubbles) {
              const progress = b.age / 0.8
              const bx = lobsterX + b.x * zoom
              const by = lobsterY + (b.y - progress * 8) * zoom
              const alpha = progress < 0.2 ? progress / 0.2 : progress > 0.7 ? (1 - progress) / 0.3 : 1
              c.globalAlpha = alpha * 0.9
              c.fillText('🫧', bx, by)
            }
            c.restore()
          },
        })
      }
      drawables.push({
        zY: charZY,
        draw: (c) => {
          c.save()
          c.translate(lobsterX, lobsterY)
          c.rotate(lobsterAngle)
          c.textAlign = 'center'
          c.textBaseline = 'middle'
          c.font = `${Math.max(14, Math.round(9 * zoom))}px serif`
          c.fillText('🦞', 0, 0)
          c.restore()
        },
      })
      continue
    }

    const sprites = ch.isCat ? getCatSprites() : getCharacterSprites(ch.palette, ch.hueShift)
    const spriteData = getCharacterSprite(ch, sprites)
    const cached = getCachedSprite(spriteData, zoom)
    // Sitting offset: shift character down when seated so they visually sit in the chair
    const sittingOffset = ch.state === CharacterState.TYPE ? CHARACTER_SITTING_OFFSET_PX : 0
    // Anchor at bottom-center of character — round to integer device pixels
    const drawX = Math.round(offsetX + ch.x * zoom - cached.width / 2)
    const drawY = Math.round(offsetY + (ch.y + sittingOffset) * zoom - cached.height)

    // Sort characters by bottom of their tile (not center) so they render
    // in front of same-row furniture (e.g. chairs) but behind furniture
    // at lower rows (e.g. desks, bookshelves that occlude from below).

    // Matrix spawn/despawn effect — skip outline, use per-pixel rendering
    if (ch.matrixEffect) {
      const mDrawX = drawX
      const mDrawY = drawY
      const mSpriteData = spriteData
      const mCh = ch
      drawables.push({
        zY: charZY,
        draw: (c) => {
          renderMatrixEffect(c, mCh, mSpriteData, mDrawX, mDrawY, zoom)
        },
      })
      continue
    }

    // White outline: full opacity for selected, 50% for hover
    const isSelected = selectedAgentId !== null && ch.id === selectedAgentId
    const isHovered = hoveredAgentId !== null && ch.id === hoveredAgentId
    if (isSelected || isHovered) {
      const outlineAlpha = isSelected ? SELECTED_OUTLINE_ALPHA : HOVERED_OUTLINE_ALPHA
      const outlineData = getOutlineSprite(spriteData)
      const outlineCached = getCachedSprite(outlineData, zoom)
      const olDrawX = drawX - zoom  // 1 sprite-pixel offset, scaled
      const olDrawY = drawY - zoom  // outline follows sitting offset via drawY
      drawables.push({
        zY: charZY - OUTLINE_Z_SORT_OFFSET, // sort just before character
        draw: (c) => {
          c.save()
          c.globalAlpha = outlineAlpha
          c.drawImage(outlineCached, olDrawX, olDrawY)
          c.restore()
        },
      })
    }

    drawables.push({
      zY: charZY,
      draw: (c) => {
        c.save()
        c.globalAlpha = 0.28
        c.fillStyle = '#000'
        c.beginPath()
        c.ellipse(
          Math.round(offsetX + ch.x * zoom),
          Math.round(offsetY + (ch.y + sittingOffset + 1) * zoom),
          Math.max(5, 3.8 * zoom),
          Math.max(2, 1.3 * zoom),
          0,
          0,
          Math.PI * 2,
        )
        c.fill()
        c.restore()

        if (ch.isActive) {
          c.save()
          const pulse = 0.45 + 0.25 * Math.sin(Date.now() / 360 + ch.id)
          c.globalAlpha = pulse
          c.strokeStyle = ch.isSubagent ? '#f87171' : '#67e8f9'
          c.lineWidth = Math.max(1, Math.round(zoom))
          c.beginPath()
          c.ellipse(
            Math.round(offsetX + ch.x * zoom),
            Math.round(offsetY + (ch.y + sittingOffset + 1) * zoom),
            Math.max(7, 4.8 * zoom),
            Math.max(3, 1.8 * zoom),
            0,
            0,
            Math.PI * 2,
          )
          c.stroke()
          c.restore()
        }
        c.drawImage(cached, drawX, drawY)
        const tileOverlayAnchorX = ch.dir === Direction.LEFT
          ? drawX + cached.width * 0.34
          : drawX + cached.width * 0.66
        const tileOverlayAnchorY = drawY + cached.height * 0.45
        renderInteractionOverlay(c, ch, tileOverlayAnchorX, tileOverlayAnchorY, zoom)
        c.save()
        c.globalAlpha = 0.26
        c.fillStyle = '#ffffff'
        c.fillRect(drawX + Math.round(cached.width * 0.38), drawY + Math.round(cached.height * 0.18), Math.max(1, Math.round(zoom)), Math.max(2, Math.round(2 * zoom)))
        c.restore()
      },
    })

    // Agent label above head
    if (ch.label) {
      const labelX = Math.round(offsetX + ch.x * zoom)
      const labelY = drawY - 2 * zoom
      const fontSize = Math.max(12, Math.round(5.25 * zoom))
      const isWorking = ch.isActive && ch.state === CharacterState.TYPE
      const now = Date.now()
      // Blink effect for working state: use time-based alpha
      const labelAlpha = isWorking ? 0.7 + 0.3 * Math.sin(now / 300) : 1.0
      let labelColor = ch.isSubagent
        ? (isWorking ? `rgba(220,38,38,${labelAlpha})` : '#991B1B')
        : (isWorking ? `rgba(34,197,94,${labelAlpha})` : '#FFD700')
      if (ch.systemRoleType === 'gateway_sre') {
        const state = ch.systemStatus ?? 'unknown'
        if (state === 'healthy') {
          const alpha = 0.65 + 0.3 * ((Math.sin(now / 760) + 1) / 2)
          labelColor = `rgba(34,197,94,${alpha})`
        } else if (state === 'degraded') {
          const alpha = 0.45 + 0.55 * ((Math.sin(now / 220) + 1) / 2)
          labelColor = `rgba(250,204,21,${alpha})`
        } else if (state === 'down') {
          const alpha = 0.28 + 0.72 * ((Math.sin(now / 110) + 1) / 2)
          labelColor = `rgba(153,27,27,${alpha})`
        } else {
          labelColor = '#9CA3AF'
        }
      }
      drawables.push({
        zY: charZY + 0.1,
        draw: (c) => {
          c.save()
          c.font = `bold ${fontSize}px sans-serif`
          c.textAlign = 'center'
          c.textBaseline = 'bottom'
          const textW = c.measureText(ch.label).width
          const padX = 4 * zoom
          const padY = 2 * zoom
          const boxX = labelX - textW / 2 - padX
          const boxY = labelY - fontSize - padY
          const boxW = textW + padX * 2
          const boxH = fontSize + padY * 2
          const r = 3 * zoom
          c.beginPath()
          c.moveTo(boxX + r, boxY)
          c.lineTo(boxX + boxW - r, boxY)
          c.arcTo(boxX + boxW, boxY, boxX + boxW, boxY + r, r)
          c.lineTo(boxX + boxW, boxY + boxH - r)
          c.arcTo(boxX + boxW, boxY + boxH, boxX + boxW - r, boxY + boxH, r)
          c.lineTo(boxX + r, boxY + boxH)
          c.arcTo(boxX, boxY + boxH, boxX, boxY + boxH - r, r)
          c.lineTo(boxX, boxY + r)
          c.arcTo(boxX, boxY, boxX + r, boxY, r)
          c.closePath()
          c.fillStyle = 'rgba(0,0,0,0.55)'
          c.fill()
          c.fillStyle = 'rgba(0,0,0,0.9)'
          c.fillText(ch.label, labelX, labelY + 1)
          c.fillStyle = labelColor
          c.fillText(ch.label, labelX, labelY)
          c.restore()
        },
      })
    }

    // Code snippet particles are rendered as DOM overlays in app/pixel-office/page.tsx
    // so they can float beyond the canvas area and pass over the top agent list.
  }

  // Sort by Y (lower = in front = drawn later)
  drawables.sort((a, b) => a.zY - b.zY)

  for (const d of drawables) {
    d.draw(ctx)
  }
}

// ── Seat indicators ─────────────────────────────────────────────

export function renderSeatIndicators(
  ctx: CanvasRenderingContext2D,
  seats: Map<string, Seat>,
  characters: Map<number, Character>,
  selectedAgentId: number | null,
  hoveredTile: { col: number; row: number } | null,
  offsetX: number,
  offsetY: number,
  zoom: number,
): void {
  if (selectedAgentId === null || !hoveredTile) return
  const selectedChar = characters.get(selectedAgentId)
  if (!selectedChar) return

  // Only show indicator for the hovered seat tile
  for (const [uid, seat] of seats) {
    if (seat.seatCol !== hoveredTile.col || seat.seatRow !== hoveredTile.row) continue

    const s = TILE_SIZE * zoom
    const x = offsetX + seat.seatCol * s
    const y = offsetY + seat.seatRow * s

    if (selectedChar.seatId === uid) {
      // Selected agent's own seat — blue
      ctx.fillStyle = SEAT_OWN_COLOR
    } else if (!seat.assigned) {
      // Available seat — green
      ctx.fillStyle = SEAT_AVAILABLE_COLOR
    } else {
      // Busy (assigned to another agent) — red
      ctx.fillStyle = SEAT_BUSY_COLOR
    }
    ctx.fillRect(x, y, s, s)
    break
  }
}

// ── Edit mode overlays ──────────────────────────────────────────

export function renderGridOverlay(
  ctx: CanvasRenderingContext2D,
  offsetX: number,
  offsetY: number,
  zoom: number,
  cols: number,
  rows: number,
  tileMap?: TileTypeVal[][],
): void {
  const s = TILE_SIZE * zoom
  ctx.strokeStyle = GRID_LINE_COLOR
  ctx.lineWidth = 1
  ctx.beginPath()
  // Vertical lines — offset by 0.5 for crisp 1px lines
  for (let c = 0; c <= cols; c++) {
    const x = offsetX + c * s + 0.5
    ctx.moveTo(x, offsetY)
    ctx.lineTo(x, offsetY + rows * s)
  }
  // Horizontal lines
  for (let r = 0; r <= rows; r++) {
    const y = offsetY + r * s + 0.5
    ctx.moveTo(offsetX, y)
    ctx.lineTo(offsetX + cols * s, y)
  }
  ctx.stroke()

  // Draw faint dashed outlines on VOID tiles
  if (tileMap) {
    ctx.save()
    ctx.strokeStyle = VOID_TILE_OUTLINE_COLOR
    ctx.lineWidth = 1
    ctx.setLineDash(VOID_TILE_DASH_PATTERN)
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (tileMap[r]?.[c] === TileType.VOID) {
          ctx.strokeRect(offsetX + c * s + 0.5, offsetY + r * s + 0.5, s - 1, s - 1)
        }
      }
    }
    ctx.restore()
  }
}

/** Draw faint expansion placeholders 1 tile outside grid bounds (ghost border). */
export function renderGhostBorder(
  ctx: CanvasRenderingContext2D,
  offsetX: number,
  offsetY: number,
  zoom: number,
  cols: number,
  rows: number,
  ghostHoverCol: number,
  ghostHoverRow: number,
): void {
  const s = TILE_SIZE * zoom
  ctx.save()

  // Collect ghost border tiles: one ring around the grid
  const ghostTiles: Array<{ c: number; r: number }> = []
  // Top and bottom rows
  for (let c = -1; c <= cols; c++) {
    ghostTiles.push({ c, r: -1 })
    ghostTiles.push({ c, r: rows })
  }
  // Left and right columns (excluding corners already added)
  for (let r = 0; r < rows; r++) {
    ghostTiles.push({ c: -1, r })
    ghostTiles.push({ c: cols, r })
  }

  for (const { c, r } of ghostTiles) {
    const x = offsetX + c * s
    const y = offsetY + r * s
    const isHovered = c === ghostHoverCol && r === ghostHoverRow
    if (isHovered) {
      ctx.fillStyle = GHOST_BORDER_HOVER_FILL
      ctx.fillRect(x, y, s, s)
    }
    ctx.strokeStyle = isHovered ? GHOST_BORDER_HOVER_STROKE : GHOST_BORDER_STROKE
    ctx.lineWidth = 1
    ctx.setLineDash(VOID_TILE_DASH_PATTERN)
    ctx.strokeRect(x + 0.5, y + 0.5, s - 1, s - 1)
  }

  ctx.restore()
}

export function renderGhostPreview(
  ctx: CanvasRenderingContext2D,
  sprite: SpriteData,
  col: number,
  row: number,
  valid: boolean,
  offsetX: number,
  offsetY: number,
  zoom: number,
): void {
  const cached = getCachedSprite(sprite, zoom)
  const x = offsetX + col * TILE_SIZE * zoom
  const y = offsetY + row * TILE_SIZE * zoom
  ctx.save()
  ctx.globalAlpha = GHOST_PREVIEW_SPRITE_ALPHA
  ctx.drawImage(cached, x, y)
  // Tint overlay
  ctx.globalAlpha = GHOST_PREVIEW_TINT_ALPHA
  ctx.fillStyle = valid ? GHOST_VALID_TINT : GHOST_INVALID_TINT
  ctx.fillRect(x, y, cached.width, cached.height)
  ctx.restore()
}

export function renderSelectionHighlight(
  ctx: CanvasRenderingContext2D,
  col: number,
  row: number,
  w: number,
  h: number,
  offsetX: number,
  offsetY: number,
  zoom: number,
): void {
  const s = TILE_SIZE * zoom
  const x = offsetX + col * s
  const y = offsetY + row * s
  ctx.save()
  ctx.strokeStyle = SELECTION_HIGHLIGHT_COLOR
  ctx.lineWidth = 2
  ctx.setLineDash(SELECTION_DASH_PATTERN)
  ctx.strokeRect(x + 1, y + 1, w * s - 2, h * s - 2)
  ctx.restore()
}

export function renderDeleteButton(
  ctx: CanvasRenderingContext2D,
  col: number,
  row: number,
  w: number,
  _h: number,
  offsetX: number,
  offsetY: number,
  zoom: number,
): DeleteButtonBounds {
  const s = TILE_SIZE * zoom
  // Position at top-right corner of selected furniture
  const cx = offsetX + (col + w) * s + 1
  const cy = offsetY + row * s - 1
  const radius = Math.max(BUTTON_MIN_RADIUS, zoom * BUTTON_RADIUS_ZOOM_FACTOR)

  // Circle background
  ctx.save()
  ctx.beginPath()
  ctx.arc(cx, cy, radius, 0, Math.PI * 2)
  ctx.fillStyle = DELETE_BUTTON_BG
  ctx.fill()

  // X mark
  ctx.strokeStyle = '#fff'
  ctx.lineWidth = Math.max(BUTTON_LINE_WIDTH_MIN, zoom * BUTTON_LINE_WIDTH_ZOOM_FACTOR)
  ctx.lineCap = 'round'
  const xSize = radius * BUTTON_ICON_SIZE_FACTOR
  ctx.beginPath()
  ctx.moveTo(cx - xSize, cy - xSize)
  ctx.lineTo(cx + xSize, cy + xSize)
  ctx.moveTo(cx + xSize, cy - xSize)
  ctx.lineTo(cx - xSize, cy + xSize)
  ctx.stroke()
  ctx.restore()

  return { cx, cy, radius }
}

export function renderRotateButton(
  ctx: CanvasRenderingContext2D,
  col: number,
  row: number,
  _w: number,
  _h: number,
  offsetX: number,
  offsetY: number,
  zoom: number,
): RotateButtonBounds {
  const s = TILE_SIZE * zoom
  // Position to the left of the delete button (which is at top-right corner)
  const radius = Math.max(BUTTON_MIN_RADIUS, zoom * BUTTON_RADIUS_ZOOM_FACTOR)
  const cx = offsetX + col * s - 1
  const cy = offsetY + row * s - 1

  // Circle background
  ctx.save()
  ctx.beginPath()
  ctx.arc(cx, cy, radius, 0, Math.PI * 2)
  ctx.fillStyle = ROTATE_BUTTON_BG
  ctx.fill()

  // Circular arrow icon
  ctx.strokeStyle = '#fff'
  ctx.lineWidth = Math.max(BUTTON_LINE_WIDTH_MIN, zoom * BUTTON_LINE_WIDTH_ZOOM_FACTOR)
  ctx.lineCap = 'round'
  const arcR = radius * BUTTON_ICON_SIZE_FACTOR
  ctx.beginPath()
  // Draw a 270-degree arc
  ctx.arc(cx, cy, arcR, -Math.PI * 0.8, Math.PI * 0.7)
  ctx.stroke()
  // Draw arrowhead at the end of the arc
  const endAngle = Math.PI * 0.7
  const endX = cx + arcR * Math.cos(endAngle)
  const endY = cy + arcR * Math.sin(endAngle)
  const arrowSize = radius * 0.35
  ctx.beginPath()
  ctx.moveTo(endX + arrowSize * 0.6, endY - arrowSize * 0.3)
  ctx.lineTo(endX, endY)
  ctx.lineTo(endX + arrowSize * 0.7, endY + arrowSize * 0.5)
  ctx.stroke()
  ctx.restore()

  return { cx, cy, radius }
}

// ── Speech bubbles ──────────────────────────────────────────────

export function renderBubbles(
  ctx: CanvasRenderingContext2D,
  characters: Character[],
  offsetX: number,
  offsetY: number,
  zoom: number,
): void {
  for (const ch of characters) {
    if (!ch.bubbleType) continue

    const sprite = ch.bubbleType === 'permission'
      ? BUBBLE_PERMISSION_SPRITE
      : BUBBLE_WAITING_SPRITE

    // Compute opacity: permission = full, waiting = fade in last 0.5s
    let alpha = 1.0
    if (ch.bubbleType === 'waiting' && ch.bubbleTimer < BUBBLE_FADE_DURATION_SEC) {
      alpha = ch.bubbleTimer / BUBBLE_FADE_DURATION_SEC
    }

    const cached = getCachedSprite(sprite, zoom)
    // Position: centered above the character's head
    // Character is anchored bottom-center at (ch.x, ch.y), sprite is 16x24
    // Place bubble above head with a small gap; follow sitting offset
    const sittingOff = ch.state === CharacterState.TYPE ? BUBBLE_SITTING_OFFSET_PX : 0
    const bubbleX = Math.round(offsetX + ch.x * zoom - cached.width / 2)
    const bubbleY = Math.round(offsetY + (ch.y + sittingOff - BUBBLE_VERTICAL_OFFSET_PX) * zoom - cached.height - 1 * zoom)

    ctx.save()
    if (alpha < 1.0) ctx.globalAlpha = alpha
    ctx.drawImage(cached, bubbleX, bubbleY)
    ctx.restore()
  }
}

export function renderPhotoComments(
  ctx: CanvasRenderingContext2D,
  characters: Character[],
  offsetX: number,
  offsetY: number,
  zoom: number,
): void {
  const lifetime = 4.0
  const canvasH = ctx.canvas.height / (window.devicePixelRatio || 1)
  for (const ch of characters) {
    if (ch.photoComments.length === 0) continue
    const sittingOff = ch.state === CharacterState.TYPE ? BUBBLE_SITTING_OFFSET_PX : 0
    const anchorX = Math.round(offsetX + ch.x * zoom)
    const anchorY = Math.round(offsetY + (ch.y + sittingOff - BUBBLE_VERTICAL_OFFSET_PX) * zoom)
    const fontSize = Math.max(10, Math.round(4 * zoom))
    const totalFloatDist = anchorY + 20 // distance from character to top of canvas

    ctx.save()
    ctx.font = `bold ${fontSize}px sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'bottom'

    for (const pc of ch.photoComments) {
      const progress = pc.age / lifetime
      let alpha = 1.0
      if (pc.age < 0.3) alpha = pc.age / 0.3
      if (progress > 0.6) alpha = (1 - progress) / 0.4
      const floatY = progress * totalFloatDist
      const baseX = anchorX + pc.x * zoom
      const baseY = anchorY - floatY

      ctx.globalAlpha = alpha * 0.95
      const tw = ctx.measureText(pc.text).width
      const px = 4 * (zoom / 3)
      const py = 2 * (zoom / 3)
      const rx = baseX - tw / 2 - px
      const ry = baseY - fontSize - py * 2
      const rw = tw + px * 2
      const rh = fontSize + py * 2
      const cr = 4

      // Background pill
      ctx.fillStyle = 'rgba(0,0,0,0.8)'
      ctx.beginPath()
      ctx.moveTo(rx + cr, ry)
      ctx.lineTo(rx + rw - cr, ry)
      ctx.quadraticCurveTo(rx + rw, ry, rx + rw, ry + cr)
      ctx.lineTo(rx + rw, ry + rh - cr)
      ctx.quadraticCurveTo(rx + rw, ry + rh, rx + rw - cr, ry + rh)
      ctx.lineTo(rx + cr, ry + rh)
      ctx.quadraticCurveTo(rx, ry + rh, rx, ry + rh - cr)
      ctx.lineTo(rx, ry + cr)
      ctx.quadraticCurveTo(rx, ry, rx + cr, ry)
      ctx.closePath()
      ctx.fill()

      // Text
      ctx.fillStyle = '#FFD700'
      ctx.fillText(pc.text, baseX, baseY - py)
    }
    ctx.restore()
  }
}

export interface ButtonBounds {
  /** Center X in device pixels */
  cx: number
  /** Center Y in device pixels */
  cy: number
  /** Radius in device pixels */
  radius: number
}

export type DeleteButtonBounds = ButtonBounds
export type RotateButtonBounds = ButtonBounds

export interface EditorRenderState {
  showGrid: boolean
  ghostSprite: SpriteData | null
  ghostCol: number
  ghostRow: number
  ghostValid: boolean
  selectedCol: number
  selectedRow: number
  selectedW: number
  selectedH: number
  hasSelection: boolean
  isRotatable: boolean
  /** Updated each frame by renderDeleteButton */
  deleteButtonBounds: DeleteButtonBounds | null
  /** Updated each frame by renderRotateButton */
  rotateButtonBounds: RotateButtonBounds | null
  /** Whether to show ghost border (expansion tiles outside grid) */
  showGhostBorder: boolean
  /** Hovered ghost border tile col (-1 to cols) */
  ghostBorderHoverCol: number
  /** Hovered ghost border tile row (-1 to rows) */
  ghostBorderHoverRow: number
}

export interface SelectionRenderState {
  selectedAgentId: number | null
  hoveredAgentId: number | null
  hoveredTile: { col: number; row: number } | null
  seats: Map<string, Seat>
  characters: Map<number, Character>
}

export function renderFrame(
  ctx: CanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
  tileMap: TileTypeVal[][],
  furniture: FurnitureInstance[],
  characters: Character[],
  zoom: number,
  panX: number,
  panY: number,
  selection?: SelectionRenderState,
  editor?: EditorRenderState,
  tileColors?: Array<FloorColor | null>,
  layoutCols?: number,
  layoutRows?: number,
  bugs?: BugEntity[],
  contributions?: ContributionData,
  photograph?: HTMLImageElement,
  gatewayHealthy?: boolean,
  referenceBaseImage?: HTMLImageElement,
  referenceAgentSprites?: ReferenceAgentSpriteSet[],
  officeTheme?: OfficeTheme,
  showNavigationDebug = false,
  hospitalWorkflowCouriers: HospitalWorkflowCourier[] = [],
): { offsetX: number; offsetY: number } {
  // Clear
  ctx.clearRect(0, 0, canvasWidth, canvasHeight)

  // Use layout dimensions (fallback to tileMap size)
  const cols = layoutCols ?? (tileMap.length > 0 ? tileMap[0].length : 0)
  const rows = layoutRows ?? tileMap.length

  // Center map in viewport + pan offset (integer device pixels)
  const mapW = cols * TILE_SIZE * zoom
  const mapH = rows * TILE_SIZE * zoom
  const offsetX = Math.floor((canvasWidth - mapW) / 2) + Math.round(panX)
  const offsetY = Math.floor((canvasHeight - mapH) / 2) + Math.round(panY)

  if (referenceBaseImage) {
    const ref = renderReferenceBaseImage(ctx, canvasWidth, canvasHeight, referenceBaseImage, officeTheme)
    if (officeTheme?.renderReferenceSignage !== false) renderOpenClawReferenceSignage(ctx, ref)
    const selectedId = selection?.selectedAgentId ?? null
    const hoveredId = selection?.hoveredAgentId ?? null
    const refScale = ref.width / (cols * TILE_SIZE)
    const refZoom = refScale
    renderReferenceSpriteAgents(ctx, characters, hospitalWorkflowCouriers, referenceAgentSprites ?? [], officeTheme, referenceBaseImage, ref.offsetX, ref.offsetY, ref.width, ref.height, refZoom, ref.scaleX, ref.scaleY, ref.sourceX, ref.sourceY, selectedId, hoveredId)
    if (showNavigationDebug) renderNavigationDebugOverlay(ctx, ref, characters, officeTheme)
    return { offsetX: ref.offsetX, offsetY: ref.offsetY }
  }

  // Draw tiles (floor + wall base color)
  const renderMode = getBaseRenderMode(cols, rows)
  const chibiBase = renderMode === 'chibi-base' || isChibiBaseLayout(cols, rows)
  const selectedId = selection?.selectedAgentId ?? null
  const hoveredId = selection?.hoveredAgentId ?? null
  if (chibiBase) {
    renderChibiBaseScene(ctx, canvasWidth, canvasHeight, characters, offsetX, offsetY, zoom, officeTheme)
  } else {
    ctx.fillStyle = BASE_VOID
    ctx.fillRect(0, 0, canvasWidth, canvasHeight)
    if (cols >= 29 && rows >= 21) renderSciFiHud(ctx, offsetX, offsetY, zoom)
    renderTileGrid(ctx, tileMap, offsetX, offsetY, zoom, tileColors, layoutCols)
    if (cols >= 29 && rows >= 21) {
      renderPixelSceneSetDressing(ctx, tileMap, offsetX, offsetY, zoom)
      renderCozyPixelRoomDetails(ctx, offsetX, offsetY, zoom)
      renderPixelBaseDepthOverlay(ctx, offsetX, offsetY, zoom)
      renderPixelRoomFloorPatterns(ctx, offsetX, offsetY, zoom)
      renderPixelRoomStructure(ctx, offsetX, offsetY, zoom)
      renderPixelRoomLighting(ctx, offsetX, offsetY, zoom)
      renderPixelTaskFlow(ctx, offsetX, offsetY, zoom)
      renderRoomOperationsOverlay(ctx, characters, offsetX, offsetY, zoom, officeTheme)
      renderPixelShipWalls(ctx, tileMap, offsetX, offsetY, zoom)
      renderPixelOfficeSignage(ctx, offsetX, offsetY, zoom, cols, rows)
    }
  }

  if (bugs && bugs.length > 0) {
    renderBugs(ctx, bugs, offsetX, offsetY, zoom)
  }

  // Seat indicators (below furniture/characters, on top of floor)
  if (selection) {
    renderSeatIndicators(ctx, selection.seats, selection.characters, selection.selectedAgentId, selection.hoveredTile, offsetX, offsetY, zoom)
  }

  // Build wall instances for z-sorting with furniture and characters
  const wallInstances = hasWallSprites() && shouldUseImportedWallSprites(cols, rows)
    ? getWallInstances(tileMap, tileColors, layoutCols)
    : []
  const allFurniture = wallInstances.length > 0
    ? [...wallInstances, ...furniture]
    : furniture

  // Draw walls + furniture + characters (z-sorted)
  if (chibiBase) {
    renderChibiAgents(ctx, characters, offsetX, offsetY, zoom, selectedId, hoveredId)
  } else {
    renderScene(ctx, allFurniture, characters, offsetX, offsetY, zoom, selectedId, hoveredId, contributions, photograph, gatewayHealthy)
  }

  // Speech bubbles (always on top of characters)
  if (!chibiBase) renderBubbles(ctx, characters, offsetX, offsetY, zoom)

  // Editor overlays
  if (editor) {
    if (editor.showGrid) {
      renderGridOverlay(ctx, offsetX, offsetY, zoom, cols, rows, tileMap)
    }
    if (editor.showGhostBorder) {
      renderGhostBorder(ctx, offsetX, offsetY, zoom, cols, rows, editor.ghostBorderHoverCol, editor.ghostBorderHoverRow)
    }
    if (editor.ghostSprite && editor.ghostCol >= 0) {
      renderGhostPreview(ctx, editor.ghostSprite, editor.ghostCol, editor.ghostRow, editor.ghostValid, offsetX, offsetY, zoom)
    }
    if (editor.hasSelection) {
      renderSelectionHighlight(ctx, editor.selectedCol, editor.selectedRow, editor.selectedW, editor.selectedH, offsetX, offsetY, zoom)
      editor.deleteButtonBounds = renderDeleteButton(ctx, editor.selectedCol, editor.selectedRow, editor.selectedW, editor.selectedH, offsetX, offsetY, zoom)
      if (editor.isRotatable) {
        editor.rotateButtonBounds = renderRotateButton(ctx, editor.selectedCol, editor.selectedRow, editor.selectedW, editor.selectedH, offsetX, offsetY, zoom)
      } else {
        editor.rotateButtonBounds = null
      }
    } else {
      editor.deleteButtonBounds = null
      editor.rotateButtonBounds = null
    }
  }

  return { offsetX, offsetY }
}
