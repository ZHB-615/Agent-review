import type { RoomId } from './roomRegistry'

export interface RoomShapeStyle {
  radius: number
  apron: number
}

export function isRoomShapeTile(room: Exclude<RoomId, 'meeting'>, c: number, r: number): boolean {
  switch (room) {
    case 'dispatch':
      return inDiamond(c, r, 4, 6, 3.2, 5.3) ||
        (c >= 2 && c <= 5 && r >= 3 && r <= 10)
    case 'research':
      return inCapsule(c, r, 10.5, 6.5, 3.4, 5.4) ||
        (c >= 9 && c <= 13 && r >= 6 && r <= 12)
    case 'build':
      return inSteppedWorkshop(c, r, 17.5, 6.6)
    case 'test':
      return inServerBay(c, r, 24.5, 6.5)
    case 'infra':
      return inCapsule(c, r, 4.5, 16.2, 4.4, 2.9)
    case 'rest':
      return inCoreLounge(c, r, 14, 16)
    case 'delivery':
      return inDeliveryDock(c, r, 23.8, 16)
  }
}

export function getRoomShapeStyle(room: RoomId): RoomShapeStyle {
  switch (room) {
    case 'rest':
    case 'meeting':
      return { radius: 0.48, apron: 0.44 }
    case 'research':
    case 'infra':
      return { radius: 0.36, apron: 0.34 }
    case 'build':
    case 'delivery':
      return { radius: 0.20, apron: 0.30 }
    case 'dispatch':
      return { radius: 0.14, apron: 0.28 }
    case 'test':
      return { radius: 0.08, apron: 0.26 }
  }
}

function inDiamond(c: number, r: number, cx: number, cy: number, rx: number, ry: number): boolean {
  return Math.abs(c - cx) / rx + Math.abs(r - cy) / ry <= 1.05
}

function inCapsule(c: number, r: number, cx: number, cy: number, rx: number, ry: number): boolean {
  const dx = Math.abs(c - cx)
  const dy = Math.abs(r - cy)
  return (dx <= rx * 0.72 && dy <= ry) ||
    ((dx - rx * 0.72) ** 2) / ((rx * 0.34) ** 2) + (dy ** 2) / (ry ** 2) <= 1
}

function inSteppedWorkshop(c: number, r: number, cx: number, cy: number): boolean {
  return (c >= 15 && c <= 20 && r >= 3 && r <= 10) ||
    (c >= 16 && c <= 21 && r >= 5 && r <= 12) ||
    (c >= 17 && c <= 19 && r >= 2 && r <= 12)
}

function inServerBay(c: number, r: number, cx: number, cy: number): boolean {
  const dx = Math.abs(c - cx)
  const dy = Math.abs(r - cy)
  return (dx <= 3.4 && dy <= 5.2) &&
    !(c <= 22 && r <= 2) &&
    !(c >= 27 && r >= 11)
}

function inCoreLounge(c: number, r: number, cx: number, cy: number): boolean {
  const dx = (c - cx) / 4.9
  const dy = (r - cy) / 3.2
  return dx * dx + dy * dy <= 1 ||
    (c >= 11 && c <= 16 && r >= 14 && r <= 18)
}

function inDeliveryDock(c: number, r: number, cx: number, cy: number): boolean {
  return inDiamond(c, r, cx, cy, 4.2, 2.8) ||
    (c >= 22 && c <= 27 && r >= 15 && r <= 18)
}
