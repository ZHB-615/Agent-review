import type { Direction } from '../types'

const DIR = {
  DOWN: 0,
  LEFT: 1,
  RIGHT: 2,
  UP: 3,
} as const satisfies Record<string, Direction>

export type RoomId =
  | 'dispatch'
  | 'research'
  | 'build'
  | 'test'
  | 'delivery'
  | 'infra'
  | 'meeting'
  | 'rest'

export interface WorkPoint {
  roomId: RoomId
  col: number
  row: number
  facingDir: Direction
  label: string
  visualMode?: 'standing' | 'seated' | 'desk'
  visualOffsetX?: number
  visualOffsetY?: number
  referenceWorldX?: number
  referenceWorldY?: number
}

export interface RoomDefinition {
  id: RoomId
  name: string
  purpose: string
  bounds: { col: number; row: number; w: number; h: number }
  workPoints: WorkPoint[]
}

export type RoomOccupancy = Record<RoomId, number>

export const ROOM_DEFINITIONS: Record<RoomId, RoomDefinition> = {
  dispatch: {
    id: 'dispatch',
    name: '调度中心',
    purpose: '任务入口与编排',
    bounds: { col: 1, row: 1, w: 6, h: 12 },
    workPoints: [
      { roomId: 'dispatch', col: 3, row: 5, facingDir: DIR.UP, label: 'coordinator-command-computer', visualMode: 'desk' },
      { roomId: 'dispatch', col: 5, row: 5, facingDir: DIR.UP, label: 'frontdesk-terminal-b', visualMode: 'desk' },
    ],
  },
  research: {
    id: 'research',
    name: '研发实验室',
    purpose: '搜索、阅读、分析与取证',
    bounds: { col: 8, row: 1, w: 6, h: 12 },
    workPoints: [
      { roomId: 'research', col: 11, row: 10, facingDir: DIR.DOWN, label: 'research-main-desk-front', visualMode: 'seated', visualOffsetX: 8, visualOffsetY: 2 },
      { roomId: 'research', col: 11, row: 6, facingDir: DIR.UP, label: 'researcher-upper-workbench-computer', visualMode: 'standing', referenceWorldX: 188.5, referenceWorldY: 115.5 },
      { roomId: 'research', col: 10, row: 7, facingDir: DIR.UP, label: 'research-terminal-b', visualMode: 'desk', visualOffsetY: 10 },
      { roomId: 'research', col: 12, row: 5, facingDir: DIR.RIGHT, label: 'research-library' },
    ],
  },
  build: {
    id: 'build',
    name: '构建工坊',
    purpose: '编辑、补丁、代码生产',
    bounds: { col: 15, row: 1, w: 6, h: 12 },
    workPoints: [
      { roomId: 'build', col: 17, row: 7, facingDir: DIR.UP, label: 'build-bench-a', visualMode: 'seated', visualOffsetY: 14 },
      { roomId: 'build', col: 18, row: 11, facingDir: DIR.UP, label: 'build-workbench-front', visualMode: 'seated', referenceWorldX: 295.5, referenceWorldY: 147.5 },
    ],
  },
  test: {
    id: 'test',
    name: '验证车间',
    purpose: '命令、测试、构建验证',
    bounds: { col: 22, row: 1, w: 6, h: 12 },
    workPoints: [
      { roomId: 'test', col: 24, row: 7, facingDir: DIR.UP, label: 'test-console-a', visualMode: 'seated', visualOffsetY: 10 },
      { roomId: 'test', col: 26, row: 10, facingDir: DIR.UP, label: 'test-workstation-computer', visualMode: 'seated', referenceWorldX: 391.5, referenceWorldY: 162.5 },
    ],
  },
  delivery: {
    id: 'delivery',
    name: '交付中心',
    purpose: '总结、文档、审阅与发布',
    bounds: { col: 20, row: 14, w: 8, h: 5 },
    workPoints: [
      { roomId: 'delivery', col: 26, row: 17, facingDir: DIR.UP, label: 'delivery-writer-computer', visualMode: 'seated', referenceWorldX: 387.5, referenceWorldY: 253.5 },
      { roomId: 'delivery', col: 24, row: 17, facingDir: DIR.UP, label: 'delivery-review-a', visualMode: 'seated' },
      { roomId: 'delivery', col: 25, row: 17, facingDir: DIR.UP, label: 'delivery-review-b', visualMode: 'seated' },
    ],
  },
  infra: {
    id: 'infra',
    name: '基础设施机房',
    purpose: '网关、模型、告警与平台状态',
    bounds: { col: 1, row: 14, w: 8, h: 5 },
    workPoints: [
      { roomId: 'infra', col: 8, row: 16, facingDir: DIR.LEFT, label: 'infra-server-console-front', visualMode: 'desk', visualOffsetX: -6, visualOffsetY: -2 },
      { roomId: 'infra', col: 4, row: 17, facingDir: DIR.LEFT, label: 'infra-rack-a' },
      { roomId: 'infra', col: 4, row: 18, facingDir: DIR.LEFT, label: 'infra-rack-b' },
      { roomId: 'infra', col: 8, row: 18, facingDir: DIR.UP, label: 'infra-sre-workstation', visualMode: 'desk', visualOffsetY: 6 },
      { roomId: 'infra', col: 8, row: 17, facingDir: DIR.UP, label: 'infra-cooler' },
    ],
  },
  meeting: {
    id: 'meeting',
    name: '协作会议室',
    purpose: '子代理协作与交接',
    bounds: { col: 10, row: 14, w: 9, h: 5 },
    workPoints: [
      { roomId: 'meeting', col: 14, row: 19, facingDir: DIR.UP, label: 'meeting-lower-computer', visualMode: 'desk', visualOffsetX: -8, visualOffsetY: 8 },
      { roomId: 'meeting', col: 4, row: 12, facingDir: DIR.UP, label: 'meeting-command-terminal', visualMode: 'seated', visualOffsetX: 10, visualOffsetY: 12 },
      { roomId: 'meeting', col: 3, row: 7, facingDir: DIR.DOWN, label: 'meeting-assist-terminal', visualMode: 'seated', visualOffsetY: -8 },
    ],
  },
  rest: {
    id: 'rest',
    name: '休整区',
    purpose: '空闲、等待与恢复',
    bounds: { col: 10, row: 14, w: 9, h: 5 },
    workPoints: [
      { roomId: 'rest', col: 11, row: 18, facingDir: DIR.UP, label: 'rest-sofa-a' },
      { roomId: 'rest', col: 17, row: 18, facingDir: DIR.UP, label: 'rest-sofa-b' },
    ],
  },
}

const TOOL_ROOM_RULES: Array<{ roomId: RoomId; patterns: RegExp[] }> = [
  {
    roomId: 'research',
    patterns: [
      /\bread\b/i,
      /\bgrep\b/i,
      /\bglob\b/i,
      /web(search|fetch)/i,
      /search/i,
      /fetch/i,
      /analy[sz]e/i,
    ],
  },
  {
    roomId: 'build',
    patterns: [
      /apply[_-]?patch/i,
      /multi[_-]?edit/i,
      /\bedit\b/i,
      /\bwrite\b/i,
      /patch/i,
      /code/i,
    ],
  },
  {
    roomId: 'test',
    patterns: [
      /\bbash\b/i,
      /\btest\b/i,
      /\blint\b/i,
      /\bbuild\b/i,
      /verify/i,
      /check/i,
      /compile/i,
    ],
  },
  {
    roomId: 'infra',
    patterns: [
      /gateway/i,
      /alert/i,
      /health/i,
      /model/i,
      /provider/i,
      /session/i,
      /token/i,
    ],
  },
  {
    roomId: 'delivery',
    patterns: [
      /summary/i,
      /final/i,
      /release/i,
      /doc/i,
      /review/i,
      /ship/i,
    ],
  },
  {
    roomId: 'meeting',
    patterns: [
      /task/i,
      /subagent/i,
      /coordinate/i,
      /handoff/i,
    ],
  },
]

export function getRoomIdForTool(tool: string | null): RoomId {
  if (!tool) return 'rest'
  for (const rule of TOOL_ROOM_RULES) {
    if (rule.patterns.some(pattern => pattern.test(tool))) {
      return rule.roomId
    }
  }
  return 'dispatch'
}

export function pickWorkPointForTool(
  tool: string | null,
  agentId: number,
  rooms: Record<RoomId, RoomDefinition> = ROOM_DEFINITIONS,
): WorkPoint {
  const roomId = getRoomIdForTool(tool)
  const points = rooms[roomId].workPoints
  const index = positiveHash(`${agentId}:${tool ?? 'idle'}`) % points.length
  return points[index]
}

export function pickWorkPointForRoom(
  roomId: RoomId,
  agentId: number,
  salt = 'profile',
  rooms: Record<RoomId, RoomDefinition> = ROOM_DEFINITIONS,
): WorkPoint {
  const points = rooms[roomId].workPoints
  const index = positiveHash(`${agentId}:${roomId}:${salt}`) % points.length
  return points[index]
}

export function getRoomOccupancy(
  characters: Array<{ currentTool: string | null; isActive: boolean }>,
  rooms: Record<RoomId, RoomDefinition> = ROOM_DEFINITIONS,
): RoomOccupancy {
  const occupancy = Object.keys(rooms).reduce((acc, roomId) => {
    acc[roomId as RoomId] = 0
    return acc
  }, {} as RoomOccupancy)

  for (const character of characters) {
    if (!character.isActive) continue
    occupancy[getRoomIdForTool(character.currentTool)]++
  }
  return occupancy
}

function positiveHash(value: string): number {
  let hash = 0
  for (let i = 0; i < value.length; i++) {
    hash = ((hash << 5) - hash + value.charCodeAt(i)) | 0
  }
  return Math.abs(hash)
}
