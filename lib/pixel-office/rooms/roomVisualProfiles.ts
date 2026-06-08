import type { RoomId } from './roomRegistry'

export type RoomVisualPattern = 'command-dais' | 'lab-pods' | 'workshop-bays' | 'server-grid' | 'core-racks' | 'lounge-island' | 'delivery-lanes'
export type RoomFloorPattern = 'radial-dais' | 'checker-lab' | 'stripe-workshop' | 'rack-grate' | 'cable-core' | 'rug-lounge' | 'lane-depot'

export interface RoomVisualProfile {
  id: RoomId
  pattern: RoomVisualPattern
  floorPattern: RoomFloorPattern
  inset: number
  detailDensity: number
  labelAnchor: 'top-left' | 'top-right' | 'bottom-left'
}

export const ROOM_VISUAL_PROFILES: Record<RoomId, RoomVisualProfile> = {
  dispatch: { id: 'dispatch', pattern: 'command-dais', floorPattern: 'radial-dais', inset: 0.42, detailDensity: 4, labelAnchor: 'top-left' },
  research: { id: 'research', pattern: 'lab-pods', floorPattern: 'checker-lab', inset: 0.34, detailDensity: 6, labelAnchor: 'top-right' },
  build: { id: 'build', pattern: 'workshop-bays', floorPattern: 'stripe-workshop', inset: 0.5, detailDensity: 5, labelAnchor: 'top-left' },
  test: { id: 'test', pattern: 'server-grid', floorPattern: 'rack-grate', inset: 0.28, detailDensity: 7, labelAnchor: 'top-right' },
  delivery: { id: 'delivery', pattern: 'delivery-lanes', floorPattern: 'lane-depot', inset: 0.38, detailDensity: 5, labelAnchor: 'bottom-left' },
  infra: { id: 'infra', pattern: 'core-racks', floorPattern: 'cable-core', inset: 0.3, detailDensity: 7, labelAnchor: 'top-left' },
  meeting: { id: 'meeting', pattern: 'lounge-island', floorPattern: 'rug-lounge', inset: 0.55, detailDensity: 4, labelAnchor: 'top-left' },
  rest: { id: 'rest', pattern: 'lounge-island', floorPattern: 'rug-lounge', inset: 0.55, detailDensity: 4, labelAnchor: 'top-left' },
}

export function getRoomVisualProfile(roomId: RoomId): RoomVisualProfile {
  return ROOM_VISUAL_PROFILES[roomId]
}
