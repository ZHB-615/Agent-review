import { TileType, FurnitureType, DEFAULT_COLS, DEFAULT_ROWS, TILE_SIZE, Direction } from '../types'
import type { TileType as TileTypeVal, OfficeLayout, PlacedFurniture, Seat, FurnitureInstance, FloorColor } from '../types'
import { getCatalogEntry } from './furnitureCatalog'
import { isWalkable } from './tileMap'
import { getColorizedSprite } from '../colorize'
import { isRoomShapeTile } from '../rooms/roomShapes'

/** Convert flat tile array from layout into 2D grid */
export function layoutToTileMap(layout: OfficeLayout): TileTypeVal[][] {
  const map: TileTypeVal[][] = []
  for (let r = 0; r < layout.rows; r++) {
    const row: TileTypeVal[] = []
    for (let c = 0; c < layout.cols; c++) {
      row.push(layout.tiles[r * layout.cols + c])
    }
    map.push(row)
  }
  return map
}

/** Convert placed furniture into renderable FurnitureInstance[] */
export function layoutToFurnitureInstances(furniture: PlacedFurniture[]): FurnitureInstance[] {
  // Pre-compute desk zY per tile so surface items can sort in front of desks
  const deskZByTile = new Map<string, number>()
  for (const item of furniture) {
    const entry = getCatalogEntry(item.type)
    if (!entry || !entry.isDesk) continue
    const deskZY = item.row * TILE_SIZE + entry.sprite.length
    for (let dr = 0; dr < entry.footprintH; dr++) {
      for (let dc = 0; dc < entry.footprintW; dc++) {
        const key = `${item.col + dc},${item.row + dr}`
        const prev = deskZByTile.get(key)
        if (prev === undefined || deskZY > prev) deskZByTile.set(key, deskZY)
      }
    }
  }

  const instances: FurnitureInstance[] = []
  for (const item of furniture) {
    const entry = getCatalogEntry(item.type)
    if (!entry) continue
    const x = item.col * TILE_SIZE
    const y = item.row * TILE_SIZE
    const spriteH = entry.sprite.length
    let zY = y + spriteH

    // Chair z-sorting: ensure characters sitting on chairs render correctly
    if (entry.category === 'chairs') {
      if (entry.orientation === 'back') {
        // Back-facing chairs render IN FRONT of the seated character
        // (the chair back visually occludes the character behind it)
        zY = (item.row + 1) * TILE_SIZE + 1
      } else {
        // All other chairs: cap zY to first row bottom so characters
        // at any seat tile render in front of the chair
        zY = (item.row + 1) * TILE_SIZE
      }
    }

    // Surface items render in front of the desk they sit on
    if (entry.canPlaceOnSurfaces) {
      for (let dr = 0; dr < entry.footprintH; dr++) {
        for (let dc = 0; dc < entry.footprintW; dc++) {
          const key = `${Math.round(item.col + dc)},${Math.round(item.row + dr)}`
          const deskZ = deskZByTile.get(key)
          if (deskZ !== undefined && deskZ + 0.5 > zY) zY = deskZ + 0.5
        }
      }
    }

    let sprite = entry.sprite
    if (item.color) {
      const { h, s, b: bv, c: cv } = item.color
      sprite = getColorizedSprite(`furn-${item.type}-${h}-${s}-${bv}-${cv}-${item.color.colorize ? 1 : 0}`, entry.sprite, item.color)
    }

    instances.push({
      uid: item.uid,
      sprite,
      x,
      y,
      zY,
      ...(entry.emoji ? { emoji: entry.emoji } : {}),
      ...(item.rotation ? { rotation: item.rotation } : {}),
      ...(entry.emojiScale ? { emojiScale: entry.emojiScale } : {}),
    })
  }
  return instances
}

/** Get all tiles blocked by furniture footprints, optionally excluding a set of tiles.
 *  Skips top backgroundTiles rows so characters can walk through them. */
export function getBlockedTiles(furniture: PlacedFurniture[], excludeTiles?: Set<string>): Set<string> {
  const tiles = new Set<string>()
  for (const item of furniture) {
    const entry = getCatalogEntry(item.type)
    if (!entry) continue
    const bgRows = entry.backgroundTiles || 0
    for (let dr = 0; dr < entry.footprintH; dr++) {
      if (dr < bgRows) continue // skip background rows — characters can walk through
      for (let dc = 0; dc < entry.footprintW; dc++) {
        const key = `${item.col + dc},${item.row + dr}`
        if (excludeTiles && excludeTiles.has(key)) continue
        tiles.add(key)
      }
    }
  }
  return tiles
}

/** Get tiles blocked for placement purposes — skips top backgroundTiles rows per item */
export function getPlacementBlockedTiles(furniture: PlacedFurniture[], excludeUid?: string): Set<string> {
  const tiles = new Set<string>()
  for (const item of furniture) {
    if (item.uid === excludeUid) continue
    const entry = getCatalogEntry(item.type)
    if (!entry) continue
    const bgRows = entry.backgroundTiles || 0
    for (let dr = 0; dr < entry.footprintH; dr++) {
      if (dr < bgRows) continue // skip background rows
      for (let dc = 0; dc < entry.footprintW; dc++) {
        tiles.add(`${item.col + dc},${item.row + dr}`)
      }
    }
  }
  return tiles
}

/** Map chair orientation to character facing direction */
function orientationToFacing(orientation: string): Direction {
  switch (orientation) {
    case 'front': return Direction.DOWN
    case 'back': return Direction.UP
    case 'left': return Direction.LEFT
    case 'right': return Direction.RIGHT
    default: return Direction.DOWN
  }
}

/** Generate seats from chair furniture.
 *  Facing priority: 1) chair orientation, 2) adjacent desk, 3) forward (DOWN). */
export function layoutToSeats(furniture: PlacedFurniture[]): Map<string, Seat> {
  const seats = new Map<string, Seat>()

  // Build set of all desk tiles
  const deskTiles = new Set<string>()
  for (const item of furniture) {
    const entry = getCatalogEntry(item.type)
    if (!entry || !entry.isDesk) continue
    for (let dr = 0; dr < entry.footprintH; dr++) {
      for (let dc = 0; dc < entry.footprintW; dc++) {
        deskTiles.add(`${item.col + dc},${item.row + dr}`)
      }
    }
  }

  const dirs: Array<{ dc: number; dr: number; facing: Direction }> = [
    { dc: 0, dr: -1, facing: Direction.UP },    // desk is above chair → face UP
    { dc: 0, dr: 1, facing: Direction.DOWN },   // desk is below chair → face DOWN
    { dc: -1, dr: 0, facing: Direction.LEFT },   // desk is left of chair → face LEFT
    { dc: 1, dr: 0, facing: Direction.RIGHT },   // desk is right of chair → face RIGHT
  ]

  // For each chair, every footprint tile becomes a seat.
  // Multi-tile chairs (e.g. 2-tile couches) produce multiple seats.
  for (const item of furniture) {
    const entry = getCatalogEntry(item.type)
    if (!entry || entry.category !== 'chairs') continue

    let seatCount = 0
    for (let dr = 0; dr < entry.footprintH; dr++) {
      for (let dc = 0; dc < entry.footprintW; dc++) {
        const tileCol = item.col + dc
        const tileRow = item.row + dr

        // Determine facing direction:
        // 1) Chair orientation takes priority
        // 2) Adjacent desk direction (use rounded coords for grid lookup)
        // 3) Default forward (DOWN)
        let facingDir: Direction = Direction.DOWN
        const roundedCol = Math.round(tileCol)
        const roundedRow = Math.round(tileRow)
        if (item.uid.startsWith('stool-r')) {
          facingDir = Direction.LEFT
        } else if (entry.orientation) {
          facingDir = orientationToFacing(entry.orientation)
        } else {
          for (const d of dirs) {
            if (deskTiles.has(`${roundedCol + d.dc},${roundedRow + d.dr}`)) {
              facingDir = d.facing
              break
            }
          }
        }

        // First seat uses chair uid (backward compat), subsequent use uid:N
        const seatUid = seatCount === 0 ? item.uid : `${item.uid}:${seatCount}`
        seats.set(seatUid, {
          uid: seatUid,
          seatCol: tileCol,
          seatRow: tileRow,
          facingDir,
          assigned: false,
        })
        seatCount++
      }
    }
  }

  return seats
}

/** Get the set of tiles occupied by seats (so they can be excluded from blocked tiles) */
export function getSeatTiles(seats: Map<string, Seat>): Set<string> {
  const tiles = new Set<string>()
  for (const seat of seats.values()) {
    tiles.add(`${Math.round(seat.seatCol)},${Math.round(seat.seatRow)}`)
  }
  return tiles
}

/** Default floor colors */
const DEFAULT_LEFT_ROOM_COLOR: FloorColor = { h: 35, s: 30, b: 15, c: 0 }  // warm beige
const DEFAULT_RIGHT_ROOM_COLOR: FloorColor = { h: 25, s: 45, b: 5, c: 10 }  // warm brown
const DEFAULT_CARPET_COLOR: FloorColor = { h: 280, s: 40, b: -5, c: 0 }     // purple
const DEFAULT_DOORWAY_COLOR: FloorColor = { h: 35, s: 25, b: 10, c: 0 }     // tan
const DEFAULT_LOUNGE_COLOR: FloorColor = { h: 200, s: 30, b: 10, c: 0 }     // cool blue

const RIGHT_WALL_STOOLS: ReadonlyArray<PlacedFurniture> = [
  // Right-office right wall: 2 vertical columns × 4 stools each
  { uid: 'stool-r1', type: FurnitureType.BENCH, col: 19, row: 3 },
  { uid: 'stool-r2', type: FurnitureType.BENCH, col: 19, row: 4.5 },
  { uid: 'stool-r3', type: FurnitureType.BENCH, col: 19, row: 6 },
  { uid: 'stool-r4', type: FurnitureType.BENCH, col: 19, row: 7.5 },
  { uid: 'stool-r5', type: FurnitureType.BENCH, col: 17, row: 3 },
  { uid: 'stool-r6', type: FurnitureType.BENCH, col: 17, row: 4.5 },
  { uid: 'stool-r7', type: FurnitureType.BENCH, col: 17, row: 6 },
  { uid: 'stool-r8', type: FurnitureType.BENCH, col: 17, row: 7.5 },
]
const LEFT_WALL_SERVER: Readonly<PlacedFurniture> = {
  uid: 'server-b-left',
  type: FurnitureType.SERVER_RACK,
  col: 1,
  row: 12,
}

function shouldRemoveRightOfficeLegacyItems(item: PlacedFurniture): boolean {
  if (item.uid.startsWith('stool-r')) return true
  if (item.uid === 'plant-r1' || item.uid === 'lamp-r' || item.uid === 'cooler-r') return true
  if (item.type === FurnitureType.PLANT && item.col === 19 && item.row === 3) return true
  if (item.type === FurnitureType.LAMP && item.col === 19 && item.row === 7) return true
  if (item.type === FurnitureType.COOLER && item.col === 18 && item.row === 7) return true
  return false
}

function normalizeRightOfficeFurniture(furniture: PlacedFurniture[]): PlacedFurniture[] {
  const base = furniture.filter((item) => !shouldRemoveRightOfficeLegacyItems(item))
  const next = base.map((item) => {
    if (item.uid === 'research-library-a') return { ...item, col: 8.5, row: 1.2 }
    if (item.uid === 'research-board') return { ...item, col: 11, row: 1.1 }
    if (item.uid === 'hub-sofa') return { ...item, col: 13.2, row: 16.4, rotation: 180 }
    if (item.uid === 'hub-bench-a') return { ...item, col: 11.3, row: 17.4 }
    if (item.uid === 'hub-bench-b') return { ...item, col: 16.2, row: 17.4 }
    if (item.uid === 'test-desk-a') return { ...item, col: 23, row: 7.2 }
    if (item.uid === 'test-desk-b') return { ...item, col: 25, row: 9.6 }
    return item
  })
  for (const stool of RIGHT_WALL_STOOLS) {
    const exists = next.some((item) => item.uid === stool.uid)
    if (!exists) next.push({ ...stool })
  }
  if (!next.some((item) => item.uid === LEFT_WALL_SERVER.uid)) {
    next.push({ ...LEFT_WALL_SERVER })
  }
  return next
}

/** Create the default office layout — high-density AI base */
export function createDefaultLayout(): OfficeLayout {
  const W = TileType.WALL
  const F1 = TileType.FLOOR_1
  const F2 = TileType.FLOOR_2
  const F3 = TileType.FLOOR_3
  const F4 = TileType.FLOOR_4
  const F5 = TileType.FLOOR_5
  const F6 = TileType.FLOOR_6

  const cols = 29
  const rows = 21
  const tiles: TileTypeVal[] = []
  const tileColors: Array<FloorColor | null> = []

  const commandColor: FloorColor = { h: 16, s: 38, b: 24, c: 7, colorize: true }
  const researchColor: FloorColor = { h: 174, s: 25, b: 26, c: 5, colorize: true }
  const buildColor: FloorColor = { h: 18, s: 34, b: 20, c: 6, colorize: true }
  const testColor: FloorColor = { h: 188, s: 22, b: 24, c: 5, colorize: true }
  const deliveryColor: FloorColor = { h: 92, s: 20, b: 24, c: 4, colorize: true }
  const infraColor: FloorColor = { h: 188, s: 24, b: 19, c: 6, colorize: true }
  const restColor: FloorColor = { h: 18, s: 36, b: 30, c: 5, colorize: true }
  const daisColor: FloorColor = { h: 25, s: 32, b: 36, c: 5, colorize: true }
  const labPadColor: FloorColor = { h: 175, s: 18, b: 34, c: 4, colorize: true }
  const workshopPadColor: FloorColor = { h: 24, s: 28, b: 32, c: 5, colorize: true }
  const testPadColor: FloorColor = { h: 190, s: 16, b: 34, c: 4, colorize: true }
  const infraPadColor: FloorColor = { h: 190, s: 18, b: 30, c: 5, colorize: true }
  const deliveryPadColor: FloorColor = { h: 95, s: 17, b: 32, c: 4, colorize: true }
  const corridorColor: FloorColor = { h: 20, s: 26, b: 34, c: 5, colorize: true }
  const wallColor: FloorColor = { h: 91, s: 22, b: 32, c: 4, colorize: true }

  function inRoomShape(room: 'dispatch' | 'research' | 'build' | 'test' | 'infra' | 'rest' | 'delivery', c: number, r: number): boolean {
    return isRoomShapeTile(room, c, r)
  }

  function inCorridor(c: number, r: number): boolean {
    return (
      // Main spine with uneven width.
      ((r === 12 || r === 13) && c >= 4 && c <= 25) ||
      (r === 11 && c >= 12 && c <= 17) ||
      // Top connections.
      (r === 6 && c >= 6 && c <= 8) ||
      (r === 6 && c >= 13 && c <= 15) ||
      (r === 6 && c >= 20 && c <= 22) ||
      // Vertical shafts.
      (c === 7 && r >= 6 && r <= 12) ||
      (c === 14 && r >= 6 && r <= 16) ||
      (c === 21 && r >= 6 && r <= 16) ||
      // Bottom connections.
      ((r === 16 || r === 17) && c >= 8 && c <= 11) ||
      ((r === 16 || r === 17) && c >= 18 && c <= 21) ||
      (r === 18 && c >= 2 && c <= 26)
    )
  }

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (r === 0 || r === rows - 1 || c === 0 || c === cols - 1) {
        tiles.push(W); tileColors.push(wallColor); continue
      }

      if (!inRoomShape('dispatch', c, r) &&
          !inRoomShape('research', c, r) &&
          !inRoomShape('build', c, r) &&
          !inRoomShape('test', c, r) &&
          !inRoomShape('infra', c, r) &&
          !inRoomShape('rest', c, r) &&
          !inRoomShape('delivery', c, r) &&
          !inCorridor(c, r)) {
        tiles.push(W); tileColors.push(wallColor); continue
      }

      if (inRoomShape('dispatch', c, r)) {
        if ((c >= 2 && c <= 4 && r >= 3 && r <= 6) ||
            (c >= 3 && c <= 5 && r >= 8 && r <= 10) ||
            (c === 1 && r >= 6 && r <= 9)) {
          tiles.push(F3); tileColors.push(daisColor); continue
        }
        tiles.push(F1); tileColors.push(commandColor)
        continue
      }
      if ((c === 6 && r >= 2 && r <= 4) ||
          (c === 8 && r >= 9 && r <= 11) ||
          (c === 13 && r >= 2 && r <= 3) ||
          (c === 16 && r >= 10 && r <= 12) ||
          (c === 20 && r >= 2 && r <= 4) ||
          (c === 23 && r >= 9 && r <= 11) ||
          (c === 9 && r >= 18) ||
          (c === 18 && r >= 14 && r <= 15) ||
          (c === 20 && r >= 18)) {
        tiles.push(W); tileColors.push(wallColor); continue
      }
      if (inRoomShape('research', c, r)) {
        if ((c >= 9 && c <= 11 && r >= 4 && r <= 7) ||
            (c >= 10 && c <= 12 && r >= 9 && r <= 11) ||
            (c === 13 && r >= 5 && r <= 8)) {
          tiles.push(F5); tileColors.push(labPadColor); continue
        }
        tiles.push(F2); tileColors.push(researchColor)
        continue
      }
      if (inRoomShape('build', c, r)) {
        if ((c >= 16 && c <= 18 && r >= 3 && r <= 5) ||
            (c >= 17 && c <= 20 && r >= 8 && r <= 10) ||
            (c === 15 && r >= 6 && r <= 9)) {
          tiles.push(F6); tileColors.push(workshopPadColor); continue
        }
        tiles.push(F3); tileColors.push(buildColor)
        continue
      }
      if (inRoomShape('test', c, r)) {
        if ((c >= 23 && c <= 25 && r >= 2 && r <= 5) ||
            (c >= 24 && c <= 27 && r >= 8 && r <= 11) ||
            (c === 22 && r >= 6 && r <= 8)) {
          tiles.push(F6); tileColors.push(testPadColor); continue
        }
        tiles.push(F5); tileColors.push(testColor)
        continue
      }
      if (inRoomShape('infra', c, r)) {
        if ((c >= 1 && c <= 4 && r >= 15 && r <= 17) ||
            (c >= 5 && c <= 7 && r >= 16 && r <= 18)) {
          tiles.push(F6); tileColors.push(infraPadColor); continue
        }
        tiles.push(F6); tileColors.push(infraColor)
        continue
      }
      if (inRoomShape('rest', c, r)) {
        tiles.push(F3); tileColors.push(restColor)
        continue
      }
      if (inRoomShape('delivery', c, r)) {
        if ((c >= 22 && c <= 24 && r >= 15 && r <= 17) ||
            (c >= 25 && c <= 27 && r >= 16 && r <= 18)) {
          tiles.push(F5); tileColors.push(deliveryPadColor); continue
        }
        tiles.push(F2); tileColors.push(deliveryColor)
        continue
      }

      tiles.push(F4); tileColors.push(corridorColor)
    }
  }

  const furniture: PlacedFurniture[] = [
    // Command deck
    { uid: 'cmd-desk-a', type: FurnitureType.DESK, col: 2, row: 3 },
    { uid: 'cmd-chair-a', type: FurnitureType.CHAIR, col: 2, row: 5 },
    { uid: 'cmd-desk-b', type: FurnitureType.TABLE_WOOD_SM_HORIZONTAL, col: 4, row: 9 },
    { uid: 'cmd-chair-b', type: FurnitureType.BENCH, col: 4.5, row: 10 },
    { uid: 'cmd-pc-a', type: FurnitureType.PC, col: 3, row: 2.75, rotation: 180 },
    { uid: 'cmd-phone', type: FurnitureType.PHONE, col: 5.2, row: 7.75 },
    { uid: 'cmd-clock', type: FurnitureType.CLOCK, col: 3, row: 0 },
    { uid: 'cmd-board', type: FurnitureType.WHITEBOARD, col: 4, row: 0 },
    { uid: 'cmd-lamp-a', type: FurnitureType.LAMP, col: 1, row: 10 },
    { uid: 'cmd-plant', type: FurnitureType.PLANT_SMALL, col: 5, row: 1 },

    // Research lab
    { uid: 'research-library-a', type: FurnitureType.LIBRARY_GRAY_FULL, col: 8.5, row: 1.2 },
    { uid: 'research-library-b', type: FurnitureType.BOOKSHELF, col: 11.5, row: 3 },
    { uid: 'research-desk-a', type: FurnitureType.TABLE_WOOD_SM_HORIZONTAL, col: 9, row: 5 },
    { uid: 'research-chair-a', type: FurnitureType.BENCH, col: 9.5, row: 6 },
    { uid: 'research-desk-b', type: FurnitureType.TABLE_WOOD_SM_HORIZONTAL, col: 10.5, row: 9 },
    { uid: 'research-chair-b', type: FurnitureType.BENCH, col: 11, row: 10 },
    { uid: 'research-pc-a', type: FurnitureType.PC, col: 9.5, row: 4.75 },
    { uid: 'research-pc-b', type: FurnitureType.PC, col: 11, row: 8.75 },
    { uid: 'research-board', type: FurnitureType.WHITEBOARD, col: 11, row: 1.1 },
    { uid: 'research-deco', type: FurnitureType.DECO_3, col: 9, row: 10 },
    { uid: 'research-plant', type: FurnitureType.PLANT_SMALL, col: 12, row: 10 },

    // Build workshop
    { uid: 'build-bench-a', type: FurnitureType.TABLE_WOOD_SM_HORIZONTAL, col: 16, row: 4 },
    { uid: 'build-chair-a', type: FurnitureType.BENCH, col: 16.5, row: 5 },
    { uid: 'build-bench-b', type: FurnitureType.TABLE_WOOD_SM_HORIZONTAL, col: 17, row: 8 },
    { uid: 'build-chair-b', type: FurnitureType.BENCH, col: 17.5, row: 9 },
    { uid: 'build-pc-a', type: FurnitureType.PC, col: 16.5, row: 3.75 },
    { uid: 'build-camera', type: FurnitureType.CAMERA, col: 19, row: 7.75 },
    { uid: 'build-deco', type: FurnitureType.DECO_3, col: 15, row: 10 },
    { uid: 'build-board', type: FurnitureType.WHITEBOARD, col: 18, row: 0 },
    { uid: 'build-tool-shelf', type: FurnitureType.BOOKSHELF, col: 19, row: 10 },
    { uid: 'build-lamp', type: FurnitureType.LAMP, col: 15, row: 2 },

    // Verification bay
    { uid: 'test-server-a', type: FurnitureType.SERVER_RACK, col: 23, row: 2 },
    { uid: 'test-server-b', type: FurnitureType.SERVER_RACK, col: 26, row: 2 },
    { uid: 'test-desk-a', type: FurnitureType.TABLE_WOOD_SM_HORIZONTAL, col: 23, row: 7.2 },
    { uid: 'test-chair-a', type: FurnitureType.BENCH, col: 23.5, row: 8 },
    { uid: 'test-desk-b', type: FurnitureType.TABLE_WOOD_SM_HORIZONTAL, col: 25, row: 9.6 },
    { uid: 'test-chair-b', type: FurnitureType.BENCH, col: 25.5, row: 11 },
    { uid: 'test-pc-a', type: FurnitureType.PC, col: 23.5, row: 6.75 },
    { uid: 'test-pc-b', type: FurnitureType.PC, col: 26, row: 9.75 },
    { uid: 'test-board', type: FurnitureType.WHITEBOARD, col: 24, row: 0 },
    { uid: 'test-water', type: FurnitureType.WATER_COOLER, col: 22, row: 10 },
    { uid: 'test-lamp', type: FurnitureType.LAMP, col: 27, row: 11 },

    // Infrastructure room
    { uid: 'infra-server-a', type: FurnitureType.SERVER_RACK, col: 1, row: 15 },
    { uid: 'infra-server-b', type: FurnitureType.SERVER_RACK, col: 4, row: 15 },
    { uid: 'infra-cooler', type: FurnitureType.WATER_COOLER, col: 7, row: 15 },
    { uid: 'infra-lamp', type: FurnitureType.LAMP, col: 2, row: 18 },
    { uid: 'infra-deco', type: FurnitureType.DECO_3, col: 6, row: 17 },

    // Rest / meeting hub
    { uid: 'hub-sofa', type: FurnitureType.SOFA, col: 13.2, row: 16.4, rotation: 180 },
    { uid: 'hub-bench-a', type: FurnitureType.BENCH, col: 11.3, row: 17.4 },
    { uid: 'hub-bench-b', type: FurnitureType.BENCH, col: 16.2, row: 17.4 },
    { uid: 'hub-fridge', type: FurnitureType.FRIDGE, col: 10, row: 15 },
    { uid: 'hub-coffee', type: FurnitureType.COFFEE, col: 14, row: 16 },
    { uid: 'hub-plant-a', type: FurnitureType.PLANT, col: 17, row: 16 },
    { uid: 'hub-painting', type: FurnitureType.PAINTING_LARGE_2, col: 13, row: 13 },
    { uid: 'hub-lamp-a', type: FurnitureType.LAMP, col: 11, row: 18 },
    { uid: 'hub-lamp-b', type: FurnitureType.LAMP, col: 17, row: 15 },

    // Delivery room
    { uid: 'delivery-board', type: FurnitureType.WHITEBOARD, col: 23, row: 13 },
    { uid: 'delivery-desk-a', type: FurnitureType.TABLE_WOOD_SM_HORIZONTAL, col: 22, row: 16 },
    { uid: 'delivery-chair-a', type: FurnitureType.BENCH, col: 22.5, row: 17 },
    { uid: 'delivery-desk-b', type: FurnitureType.TABLE_WOOD_SM_HORIZONTAL, col: 25, row: 16 },
    { uid: 'delivery-chair-b', type: FurnitureType.BENCH, col: 25.5, row: 17 },
    { uid: 'delivery-pc-a', type: FurnitureType.PC, col: 22.5, row: 15.75 },
    { uid: 'delivery-pc-b', type: FurnitureType.PC, col: 25.5, row: 15.75 },
    { uid: 'delivery-plant', type: FurnitureType.PLANT_SMALL, col: 26, row: 17 },
    { uid: 'delivery-clock', type: FurnitureType.CLOCK, col: 21, row: 13 },
    { uid: 'delivery-lamp', type: FurnitureType.LAMP, col: 26, row: 18 },
  ]

  return { version: 1, cols, rows, tiles, tileColors, furniture }
}

/** Serialize layout to JSON string */
export function serializeLayout(layout: OfficeLayout): string {
  return JSON.stringify(layout)
}

/** Deserialize layout from JSON string, migrating old tile types if needed */
export function deserializeLayout(json: string): OfficeLayout | null {
  try {
    const obj = JSON.parse(json)
    if (obj && obj.version === 1 && Array.isArray(obj.tiles) && Array.isArray(obj.furniture)) {
      return migrateLayout(obj as OfficeLayout)
    }
  } catch { /* ignore parse errors */ }
  return null
}

/**
 * Ensure layout has tileColors. If missing, generate defaults based on tile types.
 * Exported for use by message handlers that receive layouts over the wire.
 */
export function migrateLayoutColors(layout: OfficeLayout): OfficeLayout {
  return migrateLayout(layout)
}

/**
 * Migrate old layouts that use legacy tile types (TILE_FLOOR=1, WOOD_FLOOR=2, CARPET=3, DOORWAY=4)
 * to the new pattern-based system. If tileColors is already present, no migration needed.
 */
function migrateLayout(layout: OfficeLayout): OfficeLayout {
  if (layout.tileColors && layout.tileColors.length === layout.tiles.length) {
    const furniture = normalizeRightOfficeFurniture(layout.furniture)
    const furnitureChanged =
      furniture.length !== layout.furniture.length ||
      furniture.some((item, index) => item !== layout.furniture[index])
    if (!furnitureChanged) return layout
    return { ...layout, furniture }
  }

  // Check if any tiles use old values (1-4) — these map directly to FLOOR_1-4
  // but need color assignments
  const tileColors: Array<FloorColor | null> = []
  for (const tile of layout.tiles) {
    switch (tile) {
      case 0: // WALL
        tileColors.push(null)
        break
      case 1: // was TILE_FLOOR → FLOOR_1 beige
        tileColors.push(DEFAULT_LEFT_ROOM_COLOR)
        break
      case 2: // was WOOD_FLOOR → FLOOR_2 brown
        tileColors.push(DEFAULT_RIGHT_ROOM_COLOR)
        break
      case 3: // was CARPET → FLOOR_3 purple
        tileColors.push(DEFAULT_CARPET_COLOR)
        break
      case 4: // was DOORWAY → FLOOR_4 tan
        tileColors.push(DEFAULT_DOORWAY_COLOR)
        break
      default:
        // New tile types (5-7) without colors — use neutral gray
        tileColors.push(tile > 0 ? { h: 0, s: 0, b: 0, c: 0 } : null)
    }
  }

  const furniture = normalizeRightOfficeFurniture(layout.furniture)
  return { ...layout, tileColors, furniture }
}

// ── Interaction Points ──────────────────────────────────────────

export interface InteractionPoint {
  col: number
  row: number
  facingDir: Direction
  furnitureType: string
}

/** Furniture types that idle characters can interact with */
const INTERACTABLE_TYPES = new Set([
  FurnitureType.COOLER, FurnitureType.WATER_COOLER,
  FurnitureType.BOOKSHELF, FurnitureType.LIBRARY_GRAY_FULL,
  FurnitureType.WHITEBOARD, FurnitureType.FRIDGE,
  FurnitureType.DECO_3,
])

/** Get interaction points adjacent to interactable furniture */
export function getInteractionPoints(
  furniture: PlacedFurniture[], tileMap: TileTypeVal[][], blockedTiles: Set<string>,
): InteractionPoint[] {
  const points: InteractionPoint[] = []
  for (const item of furniture) {
    const entry = getCatalogEntry(item.type)
    if (!entry || !INTERACTABLE_TYPES.has(item.type as any)) continue
    // Check tiles along the bottom edge + 1 row below the furniture
    for (let dc = 0; dc < entry.footprintW; dc++) {
      const belowCol = Math.round(item.col + dc)
      const belowRow = Math.round(item.row + entry.footprintH)
      if (isWalkable(belowCol, belowRow, tileMap, blockedTiles)) {
        points.push({ col: belowCol, row: belowRow, facingDir: Direction.UP, furnitureType: item.type })
      }
    }
    // Check tiles along the left edge
    for (let dr = 0; dr < entry.footprintH; dr++) {
      const leftCol = Math.round(item.col - 1)
      const leftRow = Math.round(item.row + dr)
      if (isWalkable(leftCol, leftRow, tileMap, blockedTiles)) {
        points.push({ col: leftCol, row: leftRow, facingDir: Direction.RIGHT, furnitureType: item.type })
      }
    }
    // Check tiles along the right edge
    for (let dr = 0; dr < entry.footprintH; dr++) {
      const rightCol = Math.round(item.col + entry.footprintW)
      const rightRow = Math.round(item.row + dr)
      if (isWalkable(rightCol, rightRow, tileMap, blockedTiles)) {
        points.push({ col: rightCol, row: rightRow, facingDir: Direction.LEFT, furnitureType: item.type })
      }
    }
  }

  // Photograph interaction points — idle characters can stop to admire it (row 1, facing up)
  // Avoid cols 15-16 which overlap with whiteboard-r interaction points
  // Duplicate points to increase weight in the random selection pool
  for (let c = 12; c <= 14; c++) {
    if (isWalkable(c, 1, tileMap, blockedTiles)) {
      points.push({ col: c, row: 1, facingDir: Direction.UP, furnitureType: 'photograph' })
      points.push({ col: c, row: 1, facingDir: Direction.UP, furnitureType: 'photograph' })
    }
  }

  return points
}

// ── Doorway Tiles ───────────────────────────────────────────────

/** Find all doorway (FLOOR_4) tiles in the layout */
export function getDoorwayTiles(layout: OfficeLayout): Array<{ col: number; row: number }> {
  const tiles: Array<{ col: number; row: number }> = []
  for (let r = 0; r < layout.rows; r++) {
    for (let c = 0; c < layout.cols; c++) {
      if (layout.tiles[r * layout.cols + c] === TileType.FLOOR_4) {
        tiles.push({ col: c, row: r })
      }
    }
  }
  return tiles
}
