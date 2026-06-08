import { Direction } from '../types'
import { ROOM_DEFINITIONS, type RoomDefinition, type RoomId } from '../rooms/roomRegistry'
import {
  financeOfficeNavigationGraph,
  hospitalOfficeNavigationGraph,
  type OfficeNavigationGraph,
} from '../navigation/officeNavigation'
import type { OfficeMapDefinition } from '../map/officeMapRuntime'
import { hospitalOfficeV2Map } from '../map/hospitalOfficeV2Map'

export type TileRect = { col: number; row: number; w: number; h: number }
export type TilePoint = { col: number; row: number }
export type ReferenceHotspot = { x: number; y: number; w: number; h: number }
export type IdlePatrolArea = { minCol: number; maxCol: number; minRow: number; maxRow: number }

export interface OfficeTheme {
  id: string
  name: string
  description: string
  referenceBaseImagePath: string
  renderReferenceSignage?: boolean
  enablePhotographViewer?: boolean
  referenceViewportMode?: 'cover' | 'contain' | 'stretch'
  referenceAgentSpriteBasePath?: string
  referenceAgentSpriteNames?: string[]
  agentSpriteProfiles?: Record<string, string>
  referenceAgentSideFacing?: Record<string, 'left' | 'right'>
  layout: {
    minCols: number
    minRows: number
    referencePixelWidth: number
  }
  rooms: Record<RoomId, RoomDefinition>
  referenceCollisionRects: TileRect[]
  referenceWalkableRects: TileRect[]
  referenceWalkableTiles: TilePoint[]
  referenceBodyMarginBlockTiles: TilePoint[]
  hotspots: {
    bulletin: ReferenceHotspot
    reception: ReferenceHotspot
    dashboard?: ReferenceHotspot
    brandPhoto?: ReferenceHotspot
    imagingReview?: ReferenceHotspot
  }
  coreAgentWorkPointLabels: Record<string, { roomId: RoomId; label: string }>
  idlePatrolAreas: Record<string, IdlePatrolArea[]>
  idlePatrolRoutes: Record<string, TilePoint[]>
  meetingSpawnPoints: Array<TilePoint & { facingDir: Direction }>
  gatewaySre: {
    standby: TilePoint
    rescueCandidates: TilePoint[]
    patrolAreas: IdlePatrolArea[]
  }
  frontdesk: {
    tile: TilePoint
    worldCol: number
    worldRow: number
  }
  navigationGraph?: OfficeNavigationGraph
  enableNavigationMovement?: boolean
  mapDefinition?: OfficeMapDefinition
}

export const DEFAULT_OFFICE_THEME_ID = 'hospital-office'
export const OFFICE_THEME_STORAGE_KEY = 'pixel-office-theme-id'

const referenceWalkableRects: TileRect[] = [
  { col: 1, row: 3, w: 2, h: 5 },
  { col: 2, row: 2, w: 5, h: 1 },
  { col: 2, row: 5, w: 5, h: 2 },
  { col: 1, row: 8, w: 6, h: 5 },
  { col: 6, row: 4, w: 1, h: 9 },
  { col: 8, row: 3, w: 6, h: 4 },
  { col: 8, row: 7, w: 6, h: 5 },
  { col: 7, row: 6, w: 8, h: 1 },
  { col: 15, row: 4, w: 6, h: 2 },
  { col: 15, row: 7, w: 6, h: 5 },
  { col: 14, row: 6, w: 8, h: 1 },
  { col: 21, row: 3, w: 2, h: 10 },
  { col: 23, row: 4, w: 6, h: 5 },
  { col: 22, row: 10, w: 7, h: 3 },
  { col: 6, row: 12, w: 6, h: 1 },
  { col: 17, row: 12, w: 9, h: 1 },
  { col: 6, row: 13, w: 20, h: 1 },
  { col: 1, row: 13, w: 8, h: 1 },
  { col: 1, row: 17, w: 8, h: 3 },
  { col: 4, row: 14, w: 5, h: 4 },
  { col: 9, row: 13, w: 11, h: 1 },
  { col: 9, row: 18, w: 11, h: 2 },
  { col: 9, row: 14, w: 2, h: 5 },
  { col: 17, row: 14, w: 3, h: 5 },
  { col: 20, row: 13, w: 9, h: 2 },
  { col: 20, row: 17, w: 9, h: 3 },
  { col: 22, row: 14, w: 7, h: 1 },
  { col: 28, row: 15, w: 1, h: 3 },
]

const referenceCollisionRects: TileRect[] = [
  { col: 1, row: 1, w: 3, h: 2 },
  { col: 3, row: 3, w: 3, h: 2 },
  { col: 1, row: 8, w: 5, h: 3 },
  { col: 1, row: 7, w: 1, h: 1 },
  { col: 5, row: 7, w: 1, h: 1 },
  { col: 1, row: 11, w: 1, h: 1 },
  { col: 5, row: 11, w: 1, h: 1 },
  { col: 8, row: 1, w: 3, h: 2 },
  { col: 11, row: 1, w: 2, h: 2 },
  { col: 9, row: 4, w: 3, h: 2 },
  { col: 8, row: 8, w: 3, h: 1 },
  { col: 11, row: 8, w: 2, h: 1 },
  { col: 12, row: 3, w: 1, h: 2 },
  { col: 15, row: 1, w: 5, h: 3 },
  { col: 15, row: 5, w: 5, h: 2 },
  { col: 15, row: 8, w: 4, h: 2 },
  { col: 19, row: 8, w: 1, h: 3 },
  { col: 22, row: 1, w: 6, h: 3 },
  { col: 23, row: 5, w: 4, h: 2 },
  { col: 23, row: 8, w: 4, h: 2 },
  { col: 22, row: 10, w: 1, h: 2 },
  { col: 1, row: 14, w: 7, h: 3 },
  { col: 2, row: 17, w: 2, h: 2 },
  { col: 5, row: 17, w: 3, h: 2 },
  { col: 11, row: 14, w: 6, h: 4 },
  { col: 10, row: 13, w: 8, h: 1 },
  { col: 12, row: 12, w: 5, h: 1 },
  { col: 10, row: 17, w: 1, h: 1 },
  { col: 18, row: 14, w: 1, h: 3 },
  { col: 20, row: 14, w: 2, h: 5 },
  { col: 22, row: 15, w: 3, h: 2 },
  { col: 25, row: 15, w: 3, h: 2 },
  { col: 24, row: 18, w: 4, h: 2 },
]

const referenceWalkableTiles: TilePoint[] = [
  { col: 3, row: 5 }, { col: 5, row: 5 },
  { col: 3, row: 7 },
  { col: 11, row: 6 }, { col: 11, row: 10 }, { col: 11, row: 11 }, { col: 10, row: 7 }, { col: 12, row: 7 }, { col: 12, row: 5 },
  { col: 17, row: 7 }, { col: 18, row: 11 },
  { col: 24, row: 7 }, { col: 26, row: 10 },
  { col: 4, row: 16 }, { col: 4, row: 17 }, { col: 4, row: 18 }, { col: 8, row: 17 }, { col: 8, row: 18 },
  { col: 11, row: 18 }, { col: 17, row: 18 },
  { col: 23, row: 17 }, { col: 25, row: 17 },
]

const referenceBodyMarginBlockTiles: TilePoint[] = [
  { col: 12, row: 12 }, { col: 13, row: 12 }, { col: 14, row: 12 }, { col: 15, row: 12 }, { col: 16, row: 12 },
  { col: 16, row: 7 }, { col: 19, row: 7 },
  { col: 16, row: 10 }, { col: 19, row: 10 },
  { col: 9, row: 6 }, { col: 10, row: 6 },
  { col: 11, row: 7 }, { col: 13, row: 7 },
  { col: 4, row: 11 },
  { col: 14, row: 18 },
]

const idlePatrolAreas: OfficeTheme['idlePatrolAreas'] = {
  'agent-main-blue': [
    { minCol: 8, maxCol: 13, minRow: 9, maxRow: 12 },
    { minCol: 6, maxCol: 11, minRow: 12, maxRow: 13 },
  ],
  'agent-lounge-blue': [
    { minCol: 9, maxCol: 19, minRow: 18, maxRow: 19 },
    { minCol: 9, maxCol: 10, minRow: 14, maxRow: 18 },
    { minCol: 17, maxCol: 19, minRow: 14, maxRow: 18 },
    { minCol: 11, maxCol: 19, minRow: 13, maxRow: 13 },
  ],
  'agent-lab-green': [
    { minCol: 8, maxCol: 13, minRow: 3, maxRow: 7 },
    { minCol: 7, maxCol: 14, minRow: 6, maxRow: 7 },
    { minCol: 8, maxCol: 13, minRow: 9, maxRow: 12 },
  ],
  'agent-build-mech': [
    { minCol: 15, maxCol: 20, minRow: 7, maxRow: 12 },
    { minCol: 14, maxCol: 21, minRow: 6, maxRow: 7 },
    { minCol: 17, maxCol: 20, minRow: 12, maxRow: 13 },
  ],
  'agent-delivery-blond': [
    { minCol: 20, maxCol: 28, minRow: 17, maxRow: 19 },
    { minCol: 20, maxCol: 28, minRow: 13, maxRow: 14 },
    { minCol: 28, maxCol: 28, minRow: 14, maxRow: 17 },
  ],
  'agent-delivery-purple': [
    { minCol: 21, maxCol: 28, minRow: 3, maxRow: 12 },
    { minCol: 20, maxCol: 28, minRow: 13, maxRow: 14 },
    { minCol: 23, maxCol: 28, minRow: 4, maxRow: 5 },
  ],
}

const idlePatrolRoutes: OfficeTheme['idlePatrolRoutes'] = {
  'agent-main-blue': [
    { col: 11, row: 11 }, { col: 8, row: 11 }, { col: 6, row: 12 }, { col: 9, row: 13 },
    { col: 11, row: 18 }, { col: 14, row: 19 }, { col: 17, row: 18 }, { col: 19, row: 13 },
    { col: 13, row: 12 }, { col: 11, row: 11 },
  ],
  'agent-lounge-blue': [
    { col: 14, row: 19 }, { col: 17, row: 18 }, { col: 19, row: 18 }, { col: 19, row: 13 },
    { col: 17, row: 13 }, { col: 17, row: 18 }, { col: 14, row: 19 }, { col: 11, row: 18 },
    { col: 9, row: 18 }, { col: 9, row: 14 }, { col: 11, row: 13 }, { col: 14, row: 19 },
  ],
  'agent-lab-green': [
    { col: 10, row: 7 }, { col: 8, row: 7 }, { col: 8, row: 3 }, { col: 12, row: 3 },
    { col: 13, row: 6 }, { col: 12, row: 7 }, { col: 13, row: 11 }, { col: 11, row: 11 },
    { col: 10, row: 7 },
  ],
  'agent-build-mech': [
    { col: 18, row: 11 }, { col: 20, row: 11 }, { col: 20, row: 7 }, { col: 20, row: 4 },
    { col: 17, row: 4 }, { col: 15, row: 4 }, { col: 17, row: 4 }, { col: 20, row: 4 },
    { col: 20, row: 11 }, { col: 18, row: 11 }, { col: 15, row: 11 }, { col: 18, row: 11 },
    { col: 20, row: 11 }, { col: 18, row: 11 },
  ],
  'agent-delivery-blond': [
    { col: 26, row: 17 }, { col: 28, row: 17 }, { col: 28, row: 14 }, { col: 24, row: 14 },
    { col: 20, row: 13 }, { col: 20, row: 19 }, { col: 23, row: 19 }, { col: 23, row: 17 },
    { col: 23, row: 17 }, { col: 25, row: 17 }, { col: 26, row: 17 },
  ],
  'agent-delivery-purple': [
    { col: 26, row: 10 }, { col: 28, row: 12 }, { col: 28, row: 4 }, { col: 24, row: 4 },
    { col: 21, row: 3 }, { col: 21, row: 12 }, { col: 24, row: 12 }, { col: 26, row: 10 },
    { col: 24, row: 7 }, { col: 26, row: 10 },
  ],
}

export const officeThemes: OfficeTheme[] = [
  {
    id: 'sci-fi-office',
    name: '科幻办公室',
    description: '当前 OpenClaw 像素办公室布局',
    referenceBaseImagePath: '/assets/pixel-office/generated/sci-fi-base.webp',
    renderReferenceSignage: true,
    referenceViewportMode: 'stretch',
    referenceAgentSpriteBasePath: '/assets/pixel-office/generated/agents/views',
    referenceAgentSpriteNames: [
      'agent-main-blue',
      'agent-info-black',
      'agent-research-black',
      'agent-lounge-blue',
      'agent-delivery-purple',
      'agent-delivery-blond',
      'agent-build-mech',
      'agent-infra-operator',
      'agent-frontdesk',
    ],
    layout: { minCols: 29, minRows: 21, referencePixelWidth: 1457 },
    rooms: ROOM_DEFINITIONS,
    referenceCollisionRects,
    referenceWalkableRects,
    referenceWalkableTiles,
    referenceBodyMarginBlockTiles,
    hotspots: {
      bulletin: { x: 58, y: 84, w: 117, h: 116 },
      reception: { x: 176, y: 138, w: 216, h: 250 },
    },
    coreAgentWorkPointLabels: {
      'agent-main-blue': { roomId: 'research', label: 'research-main-desk-front' },
      'agent-lounge-blue': { roomId: 'meeting', label: 'meeting-command-terminal' },
      'agent-lab-green': { roomId: 'research', label: 'researcher-upper-workbench-computer' },
      'agent-build-mech': { roomId: 'build', label: 'build-workbench-front' },
      'agent-delivery-blond': { roomId: 'delivery', label: 'delivery-writer-computer' },
      'agent-delivery-purple': { roomId: 'test', label: 'test-workstation-computer' },
    },
    idlePatrolAreas,
    idlePatrolRoutes,
    meetingSpawnPoints: [
      { col: 3, row: 11, facingDir: Direction.DOWN },
      { col: 4, row: 12, facingDir: Direction.UP },
      { col: 5, row: 12, facingDir: Direction.UP },
      { col: 6, row: 12, facingDir: Direction.LEFT },
      { col: 7, row: 12, facingDir: Direction.LEFT },
    ],
    gatewaySre: {
      standby: { col: 8, row: 18 },
      rescueCandidates: [
        { col: 8, row: 18 },
        { col: 8, row: 17 },
        { col: 4, row: 16 },
        { col: 4, row: 17 },
        { col: 4, row: 18 },
      ],
      patrolAreas: [
        { minCol: 1, maxCol: 8, minRow: 13, maxRow: 19 },
        { minCol: 6, maxCol: 10, minRow: 12, maxRow: 13 },
      ],
    },
    frontdesk: {
      tile: { col: 4, row: 4 },
      worldCol: 5.20,
      worldRow: 3.86,
    },
  },
  {
    id: 'finance-office',
    name: '金融办公室',
    description: 'OpenClaw 金融 WebUI 办公室，使用手工导航图控制 agent 路线',
    referenceBaseImagePath: '/assets/pixel-office/generated/image-1779431102591.png',
    renderReferenceSignage: false,
    referenceViewportMode: 'stretch',
    referenceAgentSpriteBasePath: '/assets/pixel-office/generated/finance-agents/views',
    referenceAgentSpriteNames: [
      'finance-main',
      'finance-coordinator',
      'finance-researcher',
      'finance-builder',
      'finance-tester',
      'finance-writer',
      'finance-sre',
      'finance-frontdesk',
    ],
    agentSpriteProfiles: {
      main: 'finance-main',
      coordinator: 'finance-coordinator',
      researcher: 'finance-researcher',
      builder: 'finance-builder',
      writer: 'finance-writer',
      tester: 'finance-tester',
      gateway_sre: 'finance-sre',
      frontdesk: 'finance-frontdesk',
    },
    layout: { minCols: 29, minRows: 21, referencePixelWidth: 1633 },
    rooms: ROOM_DEFINITIONS,
    referenceCollisionRects,
    referenceWalkableRects,
    referenceWalkableTiles,
    referenceBodyMarginBlockTiles,
    hotspots: {
      bulletin: { x: 84, y: 70, w: 330, h: 170 },
      reception: { x: 74, y: 212, w: 330, h: 122 },
    },
    coreAgentWorkPointLabels: {
      'agent-main-blue': { roomId: 'meeting', label: 'meeting-command-terminal' },
      'agent-lounge-blue': { roomId: 'meeting', label: 'meeting-command-terminal' },
      'agent-lab-green': { roomId: 'research', label: 'researcher-upper-workbench-computer' },
      'agent-build-mech': { roomId: 'build', label: 'build-workbench-front' },
      'agent-delivery-blond': { roomId: 'delivery', label: 'delivery-writer-computer' },
      'agent-delivery-purple': { roomId: 'test', label: 'test-workstation-computer' },
    },
    idlePatrolAreas,
    idlePatrolRoutes,
    meetingSpawnPoints: [
      { col: 8, row: 7, facingDir: Direction.RIGHT },
      { col: 9, row: 7, facingDir: Direction.RIGHT },
      { col: 10, row: 7, facingDir: Direction.RIGHT },
      { col: 11, row: 7, facingDir: Direction.RIGHT },
    ],
    gatewaySre: {
      standby: { col: 25, row: 4 },
      rescueCandidates: [{ col: 25, row: 4 }, { col: 26, row: 4 }],
      patrolAreas: [{ minCol: 22, maxCol: 28, minRow: 2, maxRow: 6 }],
    },
    frontdesk: {
      tile: { col: 4, row: 6 },
      worldCol: 4,
      worldRow: 6,
    },
    navigationGraph: financeOfficeNavigationGraph,
    enableNavigationMovement: true,
  },
  {
    id: 'hospital-office',
    name: '医院办公室',
    description: 'OpenClaw 明亮医院风 WebUI 办公室，用病例卡展示动态 agent 协作流转',
    referenceBaseImagePath: '/assets/pixel-office/generated/hospital-office-v3-4k.webp',
    renderReferenceSignage: false,
    enablePhotographViewer: false,
    referenceViewportMode: 'stretch',
    referenceAgentSpriteBasePath: '/assets/pixel-office/generated/hospital-agents/views',
    referenceAgentSpriteNames: [
      'hospital-main',
      'hospital-coordinator',
      'hospital-researcher',
      'hospital-builder',
      'hospital-tester',
      'hospital-writer',
      'hospital-sre',
      'hospital-frontdesk',
      'hospital-assistant',
    ],
    agentSpriteProfiles: {
      main: 'hospital-main',
      coordinator: 'hospital-coordinator',
      researcher: 'hospital-researcher',
      builder: 'hospital-builder',
      writer: 'hospital-writer',
      tester: 'hospital-tester',
      gateway_sre: 'hospital-sre',
      frontdesk: 'hospital-frontdesk',
      fallback: 'hospital-assistant',
    },
    referenceAgentSideFacing: {
      'hospital-builder': 'right',
      'hospital-coordinator': 'right',
      'hospital-researcher': 'right',
      'hospital-tester': 'right',
      'hospital-assistant': 'right',
    },
    layout: { minCols: 29, minRows: 21, referencePixelWidth: 1672 },
    rooms: ROOM_DEFINITIONS,
    referenceCollisionRects,
    referenceWalkableRects,
    referenceWalkableTiles,
    referenceBodyMarginBlockTiles,
    hotspots: {
      bulletin: { x: 694, y: 498, w: 245, h: 147 },
      reception: { x: 123, y: 98, w: 294, h: 204 },
      dashboard: { x: 1450, y: 620, w: 430, h: 300 },
      brandPhoto: { x: 1610, y: 1560, w: 365, h: 245 },
      imagingReview: { x: 2300, y: 80, w: 470, h: 540 },
    },
    coreAgentWorkPointLabels: {
      'agent-main-blue': { roomId: 'meeting', label: 'meeting-command-terminal' },
      'agent-lounge-blue': { roomId: 'meeting', label: 'meeting-command-terminal' },
      'agent-lab-green': { roomId: 'research', label: 'researcher-upper-workbench-computer' },
      'agent-build-mech': { roomId: 'build', label: 'build-workbench-front' },
      'agent-delivery-blond': { roomId: 'delivery', label: 'delivery-writer-computer' },
      'agent-delivery-purple': { roomId: 'test', label: 'test-workstation-computer' },
    },
    idlePatrolAreas,
    idlePatrolRoutes,
    meetingSpawnPoints: [
      { col: 13, row: 11, facingDir: Direction.UP },
      { col: 14, row: 11, facingDir: Direction.UP },
      { col: 15, row: 11, facingDir: Direction.UP },
      { col: 16, row: 11, facingDir: Direction.UP },
    ],
    gatewaySre: {
      standby: { col: 5, row: 15 },
      rescueCandidates: [{ col: 5, row: 15 }, { col: 6, row: 15 }],
      patrolAreas: [{ minCol: 1, maxCol: 8, minRow: 13, maxRow: 19 }],
    },
    frontdesk: {
      tile: { col: 4, row: 5 },
      worldCol: 4,
      worldRow: 5,
    },
    navigationGraph: hospitalOfficeNavigationGraph,
    enableNavigationMovement: false,
    mapDefinition: hospitalOfficeV2Map,
  },
]

export function getOfficeTheme(themeId: string | null | undefined): OfficeTheme {
  return officeThemes.find((theme) => theme.id === themeId) ?? officeThemes[0]
}
