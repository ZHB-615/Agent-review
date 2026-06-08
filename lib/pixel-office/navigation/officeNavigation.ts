export type NavigationRoomId =
  | 'main-entrance'
  | 'coordinator-command'
  | 'research-analysis'
  | 'agent-pods'
  | 'trading-engineering'
  | 'data-center'
  | 'risk-testing'
  | 'report-writing'
  | 'knowledge-library'
  | 'strategy-room'
  | 'lounge'
  | 'triage-desk'
  | 'main-diagnosis'
  | 'consultation-room'
  | 'lab-imaging'
  | 'treatment-room'
  | 'quality-review'
  | 'records-archive'
  | 'equipment-ops'
  | 'assistant-desk'

export type NavigationNodeKind = 'main-path' | 'door-outside' | 'door-inside' | 'safe-dock'

export interface NavigationNode {
  id: string
  x: number
  y: number
  kind: NavigationNodeKind
  roomId?: NavigationRoomId
  label?: string
}

export interface RoomEntranceRoute {
  roomId: NavigationRoomId
  mainLoopNodeId: string
  doorOutside: NavigationNode
  doorInside: NavigationNode
  standPoint: NavigationNode
}

export interface NavigationRoomTarget {
  roomId: NavigationRoomId
  mainLoopNodeId: string
  entryOutsideNodeId: string
  entryInsideNodeId: string
  safeDockNodeIds: string[]
}

export interface OfficeNavigationGraph {
  id: string
  originalSize: { width: number; height: number }
  agentSafeRadiusPx: number
  mainLoop: NavigationNode[]
  roomBranches: Record<NavigationRoomId, RoomEntranceRoute>
  rooms: Record<NavigationRoomId, NavigationRoomTarget>
  roleRoomTargets: Record<string, NavigationRoomId>
  roleDockTargets?: Record<string, NavigationNode>
  customDockTargets?: NavigationNode[]
}

function positiveHash(value: string): number {
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

// Coordinate standard: every point below is measured against the actual
// finance background asset at public/assets/pixel-office/generated/image-1779431102591.png.
// Browser screenshots are only review references; do not use screenshot pixels
// as canonical coordinates because the canvas scales the source image to fit.
const financeBackgroundSize = { width: 1633, height: 963 } as const

const mainLoop: NavigationNode[] = [
  { id: 'loop-left-top', x: 430, y: 345, kind: 'main-path', label: '左上圆环' },
  { id: 'loop-top-left-run', x: 560, y: 303, kind: 'main-path', label: '上灯带左段' },
  { id: 'loop-top-pods', x: 815, y: 303, kind: 'main-path', label: '上灯带中段' },
  { id: 'loop-top-trading', x: 1050, y: 303, kind: 'main-path', label: '上灯带右段' },
  { id: 'loop-right-top', x: 1211, y: 345, kind: 'main-path', label: '右上圆环' },
  { id: 'loop-right-mid', x: 1211, y: 492, kind: 'main-path', label: '右侧竖灯带' },
  { id: 'loop-right-bottom', x: 1211, y: 685, kind: 'main-path', label: '右下圆环' },
  { id: 'loop-bottom-right-run', x: 1090, y: 674, kind: 'main-path', label: '右下通道' },
  { id: 'loop-lounge-right', x: 1003, y: 714, kind: 'main-path', label: '休息区右上' },
  { id: 'loop-lounge-bottom-right', x: 974, y: 905, kind: 'main-path', label: '休息区右下' },
  { id: 'loop-lounge-bottom-left', x: 663, y: 898, kind: 'main-path', label: '休息区左下' },
  { id: 'loop-lounge-left', x: 640, y: 735, kind: 'main-path', label: '休息区左上' },
  { id: 'loop-bottom-left-run', x: 535, y: 685, kind: 'main-path', label: '左下通道' },
  { id: 'loop-left-bottom', x: 409, y: 618, kind: 'main-path', label: '左下圆环' },
  { id: 'loop-left-mid', x: 428, y: 492, kind: 'main-path', label: '左侧竖灯带' },
]

function entrance(
  roomId: NavigationRoomId,
  mainLoopNodeId: string,
  doorOutside: Omit<NavigationNode, 'kind' | 'roomId'>,
  doorInside: Omit<NavigationNode, 'kind' | 'roomId'>,
  standPoint: Omit<NavigationNode, 'kind' | 'roomId'>,
): RoomEntranceRoute {
  return {
    roomId,
    mainLoopNodeId,
    doorOutside: { ...doorOutside, kind: 'door-outside', roomId },
    doorInside: { ...doorInside, kind: 'door-inside', roomId },
    standPoint: { ...standPoint, kind: 'safe-dock', roomId },
  }
}

const roomBranches = {
  'main-entrance': entrance(
    'main-entrance',
    'loop-left-top',
    { id: 'entrance-door-outside', x: 388, y: 302, label: '入口门外' },
    { id: 'entrance-door-inside', x: 345, y: 268, label: '入口门内' },
    { id: 'entrance-stand', x: 144, y: 265, label: '入口停靠' },
  ),
  'research-analysis': entrance(
    'research-analysis',
    'loop-top-left-run',
    { id: 'research-door-outside', x: 560, y: 290, label: '投研门外' },
    { id: 'research-door-inside', x: 560, y: 250, label: '投研门内' },
    { id: 'research-stand', x: 551, y: 188, label: '投研停靠' },
  ),
  'agent-pods': entrance(
    'agent-pods',
    'loop-top-pods',
    { id: 'pods-door-outside', x: 815, y: 290, label: 'Pods门外' },
    { id: 'pods-door-inside', x: 815, y: 250, label: 'Pods门内' },
    { id: 'pods-stand', x: 816, y: 181, label: 'Pods停靠' },
  ),
  'trading-engineering': entrance(
    'trading-engineering',
    'loop-top-trading',
    { id: 'trading-door-outside', x: 1050, y: 290, label: '交易门外' },
    { id: 'trading-door-inside', x: 1050, y: 250, label: '交易门内' },
    { id: 'trading-stand', x: 1062, y: 191, label: '交易停靠' },
  ),
  'data-center': entrance(
    'data-center',
    'loop-right-top',
    { id: 'data-door-outside', x: 1208, y: 291, label: '数据门外' },
    { id: 'data-door-inside', x: 1315, y: 276, label: '数据门内' },
    { id: 'data-stand', x: 1378, y: 214, label: '数据停靠' },
  ),
  'risk-testing': entrance(
    'risk-testing',
    'loop-right-mid',
    { id: 'risk-door-outside', x: 1277, y: 689, label: '风控门外' },
    { id: 'risk-door-inside', x: 1332, y: 623, label: '风控门内' },
    { id: 'risk-stand', x: 1368, y: 543, label: '风控停靠' },
  ),
  'report-writing': entrance(
    'report-writing',
    'loop-right-bottom',
    { id: 'report-door-outside', x: 1285, y: 683, label: '报告门外' },
    { id: 'report-door-inside', x: 1297, y: 765, label: '报告门内' },
    { id: 'report-stand', x: 1326, y: 807, label: '报告停靠' },
  ),
  'knowledge-library': entrance(
    'knowledge-library',
    'loop-left-bottom',
    { id: 'library-door-outside', x: 340, y: 690, label: '资料库门外' },
    { id: 'library-door-inside', x: 340, y: 780, label: '资料库门内' },
    { id: 'library-stand', x: 278, y: 867, label: '资料库停靠' },
  ),
  'strategy-room': entrance(
    'strategy-room',
    'loop-bottom-left-run',
    { id: 'strategy-door-outside', x: 425, y: 670, label: '会议室门外' },
    { id: 'strategy-door-inside', x: 320, y: 654, label: '会议室门内' },
    { id: 'strategy-stand', x: 282, y: 591, label: '会议室停靠' },
  ),
  'coordinator-command': entrance(
    'coordinator-command',
    'loop-lounge-left',
    { id: 'command-door-outside', x: 640, y: 704, label: '指挥区门外' },
    { id: 'command-door-inside', x: 690, y: 660, label: '指挥区门内' },
    { id: 'command-stand', x: 805, y: 625, label: '指挥区停靠' },
  ),
  lounge: entrance(
    'lounge',
    'loop-lounge-bottom-right',
    { id: 'lounge-door-outside', x: 900, y: 895, label: '休息区门外' },
    { id: 'lounge-door-inside', x: 900, y: 835, label: '休息区门内' },
    { id: 'lounge-stand', x: 855, y: 790, label: '休息区停靠' },
  ),
} satisfies Partial<Record<NavigationRoomId, RoomEntranceRoute>>

function toRoomTarget(route: RoomEntranceRoute): NavigationRoomTarget {
  return {
    roomId: route.roomId,
    mainLoopNodeId: route.mainLoopNodeId,
    entryOutsideNodeId: route.doorOutside.id,
    entryInsideNodeId: route.doorInside.id,
    safeDockNodeIds: [route.standPoint.id],
  }
}

export const financeOfficeNavigationGraph: OfficeNavigationGraph = {
  id: 'finance-office-main-loop',
  originalSize: financeBackgroundSize,
  agentSafeRadiusPx: 22,
  mainLoop,
  roomBranches: roomBranches as Record<NavigationRoomId, RoomEntranceRoute>,
  rooms: Object.fromEntries(
    Object.values(roomBranches).map((route) => [route.roomId, toRoomTarget(route)]),
  ) as Record<NavigationRoomId, NavigationRoomTarget>,
  roleRoomTargets: {
    main: 'coordinator-command',
    coordinator: 'coordinator-command',
    researcher: 'research-analysis',
    builder: 'trading-engineering',
    writer: 'report-writing',
    tester: 'risk-testing',
    gateway_sre: 'data-center',
    frontdesk: 'main-entrance',
  },
  roleDockTargets: {
    main: {
      id: 'main-command-stand',
      x: 735,
      y: 625,
      kind: 'safe-dock',
      roomId: 'coordinator-command',
      label: 'Main 指挥区停靠',
    },
    coordinator: {
      id: 'coordinator-command-stand',
      x: 875,
      y: 625,
      kind: 'safe-dock',
      roomId: 'coordinator-command',
      label: 'Coordinator 指挥区停靠',
    },
  },
  customDockTargets: [
    { id: 'custom-research-stand', x: 551, y: 188, kind: 'safe-dock', roomId: 'research-analysis', label: '自定义 Agent 投研停靠' },
    { id: 'custom-pods-stand', x: 816, y: 181, kind: 'safe-dock', roomId: 'agent-pods', label: '自定义 Agent Pods 停靠' },
    { id: 'custom-trading-stand', x: 1062, y: 191, kind: 'safe-dock', roomId: 'trading-engineering', label: '自定义 Agent 交易停靠' },
    { id: 'custom-report-stand', x: 1326, y: 807, kind: 'safe-dock', roomId: 'report-writing', label: '自定义 Agent 报告停靠' },
    { id: 'custom-library-stand', x: 278, y: 867, kind: 'safe-dock', roomId: 'knowledge-library', label: '自定义 Agent 资料库停靠' },
  ],
}

const hospitalBackgroundSize = { width: 1672, height: 941 } as const

const hospitalMainLoop: NavigationNode[] = [
  { id: 'hospital-loop-entrance', x: 836, y: 850, kind: 'main-path', label: '医院入口' },
  { id: 'hospital-loop-mid', x: 836, y: 505, kind: 'main-path', label: '中央走廊' },
  { id: 'hospital-loop-top', x: 836, y: 298, kind: 'main-path', label: '北侧走廊' },
  { id: 'hospital-loop-left-top', x: 519, y: 298, kind: 'main-path', label: '左上走廊' },
  { id: 'hospital-loop-left-mid', x: 465, y: 474, kind: 'main-path', label: '左侧走廊' },
  { id: 'hospital-loop-left-bottom', x: 474, y: 670, kind: 'main-path', label: '左下走廊' },
  { id: 'hospital-loop-bottom', x: 836, y: 715, kind: 'main-path', label: '南侧走廊' },
  { id: 'hospital-loop-right-bottom', x: 1208, y: 670, kind: 'main-path', label: '右下走廊' },
  { id: 'hospital-loop-right-mid', x: 1221, y: 474, kind: 'main-path', label: '右侧走廊' },
  { id: 'hospital-loop-right-top', x: 1163, y: 298, kind: 'main-path', label: '右上走廊' },
]

const hospitalRoomBranches = {
  'triage-desk': entrance(
    'triage-desk',
    'hospital-loop-left-top',
    { id: 'hospital-triage-door-outside', x: 335, y: 298, label: '分诊门外' },
    { id: 'hospital-triage-door-inside', x: 294, y: 261, label: '分诊门内' },
    { id: 'hospital-triage-stand', x: 233, y: 188, label: '分诊台' },
  ),
  'main-diagnosis': entrance(
    'main-diagnosis',
    'hospital-loop-top',
    { id: 'hospital-main-door-outside', x: 836, y: 294, label: '主诊门外' },
    { id: 'hospital-main-door-inside', x: 836, y: 257, label: '主诊门内' },
    { id: 'hospital-main-stand', x: 841, y: 188, label: '主诊工作位' },
  ),
  'consultation-room': entrance(
    'consultation-room',
    'hospital-loop-right-top',
    { id: 'hospital-consult-door-outside', x: 1139, y: 298, label: '会诊门外' },
    { id: 'hospital-consult-door-inside', x: 1160, y: 257, label: '会诊门内' },
    { id: 'hospital-consult-stand', x: 1315, y: 188, label: '会诊桌' },
  ),
  'lab-imaging': entrance(
    'lab-imaging',
    'hospital-loop-left-mid',
    { id: 'hospital-lab-door-outside', x: 453, y: 433, label: '检验门外' },
    { id: 'hospital-lab-door-inside', x: 384, y: 400, label: '检验门内' },
    { id: 'hospital-lab-stand', x: 204, y: 388, label: '检验影像位' },
  ),
  'treatment-room': entrance(
    'treatment-room',
    'hospital-loop-right-mid',
    { id: 'hospital-treatment-door-outside', x: 1225, y: 441, label: '处置门外' },
    { id: 'hospital-treatment-door-inside', x: 1274, y: 413, label: '处置门内' },
    { id: 'hospital-treatment-stand', x: 1438, y: 388, label: '处置工作台' },
  ),
  'quality-review': entrance(
    'quality-review',
    'hospital-loop-left-bottom',
    { id: 'hospital-quality-door-outside', x: 462, y: 637, label: '复核门外' },
    { id: 'hospital-quality-door-inside', x: 364, y: 609, label: '复核门内' },
    { id: 'hospital-quality-stand', x: 216, y: 621, label: '复核设备位' },
  ),
  'records-archive': entrance(
    'records-archive',
    'hospital-loop-right-bottom',
    { id: 'hospital-records-door-outside', x: 1225, y: 633, label: '归档门外' },
    { id: 'hospital-records-door-inside', x: 1290, y: 600, label: '归档门内' },
    { id: 'hospital-records-stand', x: 1458, y: 621, label: '病历归档位' },
  ),
  'equipment-ops': entrance(
    'equipment-ops',
    'hospital-loop-left-bottom',
    { id: 'hospital-equipment-door-outside', x: 417, y: 600, label: '设备门外' },
    { id: 'hospital-equipment-door-inside', x: 319, y: 576, label: '设备门内' },
    { id: 'hospital-equipment-stand', x: 176, y: 556, label: '设备运维位' },
  ),
  'assistant-desk': entrance(
    'assistant-desk',
    'hospital-loop-bottom',
    { id: 'hospital-assistant-door-outside', x: 841, y: 715, label: '助理门外' },
    { id: 'hospital-assistant-door-inside', x: 841, y: 657, label: '助理门内' },
    { id: 'hospital-assistant-stand', x: 841, y: 588, label: '助理工作位' },
  ),
} satisfies Partial<Record<NavigationRoomId, RoomEntranceRoute>>

export const hospitalOfficeNavigationGraph: OfficeNavigationGraph = {
  id: 'hospital-office-main-loop',
  originalSize: hospitalBackgroundSize,
  agentSafeRadiusPx: 24,
  mainLoop: hospitalMainLoop,
  roomBranches: hospitalRoomBranches as Record<NavigationRoomId, RoomEntranceRoute>,
  rooms: Object.fromEntries(
    Object.values(hospitalRoomBranches).map((route) => [route.roomId, toRoomTarget(route)]),
  ) as Record<NavigationRoomId, NavigationRoomTarget>,
  roleRoomTargets: {
    main: 'main-diagnosis',
    coordinator: 'consultation-room',
    researcher: 'lab-imaging',
    builder: 'treatment-room',
    writer: 'records-archive',
    tester: 'quality-review',
    gateway_sre: 'equipment-ops',
    frontdesk: 'triage-desk',
    fallback: 'assistant-desk',
  },
  roleDockTargets: {
    main: {
      id: 'hospital-main-lead-stand',
      x: 776,
      y: 196,
      kind: 'safe-dock',
      roomId: 'main-diagnosis',
      label: '主诊 Agent 工作位',
    },
    coordinator: {
      id: 'hospital-coordinator-consult-stand',
      x: 1274,
      y: 208,
      kind: 'safe-dock',
      roomId: 'consultation-room',
      label: '会诊 Agent 工作位',
    },
    fallback: {
      id: 'hospital-assistant-fallback-stand',
      x: 866,
      y: 588,
      kind: 'safe-dock',
      roomId: 'assistant-desk',
      label: '通用助理工作位',
    },
  },
  customDockTargets: [
    { id: 'hospital-custom-triage-stand', x: 866, y: 588, kind: 'safe-dock', roomId: 'assistant-desk', label: '自定义 Agent 分诊台' },
    { id: 'hospital-custom-consult-stand', x: 1274, y: 208, kind: 'safe-dock', roomId: 'consultation-room', label: '自定义 Agent 会诊室' },
    { id: 'hospital-custom-imaging-stand', x: 1012, y: 230, kind: 'safe-dock', roomId: 'lab-imaging', label: '自定义 Agent 影像区' },
    { id: 'hospital-custom-records-stand', x: 348, y: 418, kind: 'safe-dock', roomId: 'records-archive', label: '自定义 Agent 档案区' },
    { id: 'hospital-custom-quality-stand', x: 1212, y: 508, kind: 'safe-dock', roomId: 'quality-review', label: '自定义 Agent 质控区' },
  ],
}

export function getNavigationNodes(graph: OfficeNavigationGraph): NavigationNode[] {
  return [
    ...graph.mainLoop,
    ...Object.values(graph.roomBranches).flatMap((route) => [
      route.doorOutside,
      route.doorInside,
      route.standPoint,
    ]),
    ...Object.values(graph.roleDockTargets ?? {}),
    ...(graph.customDockTargets ?? []),
  ]
}

export function getNavigationDebugEdges(graph: OfficeNavigationGraph): Array<[NavigationNode, NavigationNode]> {
  const loopEdges = graph.mainLoop.flatMap((node, index) => {
    const next = graph.mainLoop[(index + 1) % graph.mainLoop.length]
    return [[node, next] as [NavigationNode, NavigationNode]]
  })
  const roomEdges = Object.values(graph.roomBranches).flatMap((route) => {
    const mainNode = getNavigationNode(graph, route.mainLoopNodeId)
    if (!mainNode) return []
    return [
      [mainNode, route.doorOutside],
      [route.doorOutside, route.doorInside],
      [route.doorInside, route.standPoint],
    ] as Array<[NavigationNode, NavigationNode]>
  })
  return [...loopEdges, ...roomEdges]
}

export function getNavigationNode(graph: OfficeNavigationGraph, nodeId: string): NavigationNode | undefined {
  return getNavigationNodes(graph).find((node) => node.id === nodeId)
}

export function nearestNavigationNode(graph: OfficeNavigationGraph, point: { x: number; y: number }): NavigationNode {
  let nearest = graph.mainLoop[0]
  let nearestDist = Number.POSITIVE_INFINITY
  for (const node of graph.mainLoop) {
    const dist = Math.hypot(node.x - point.x, node.y - point.y)
    if (dist < nearestDist) {
      nearest = node
      nearestDist = dist
    }
  }
  return nearest
}

export function pickRoomSafeDock(graph: OfficeNavigationGraph, roomId: NavigationRoomId): string {
  return graph.roomBranches[roomId].standPoint.id
}

export function pickRoleSafeDock(graph: OfficeNavigationGraph, roleKey: string | null, roomId: NavigationRoomId): string {
  const roleDock = roleKey ? graph.roleDockTargets?.[roleKey] : undefined
  return roleDock?.roomId === roomId ? roleDock.id : pickRoomSafeDock(graph, roomId)
}

export function pickCustomSafeDock(graph: OfficeNavigationGraph, customKey: string): NavigationNode | null {
  const docks = graph.customDockTargets ?? []
  if (docks.length === 0) return null
  return docks[positiveHash(customKey) % docks.length] ?? null
}

function dedupeNavigationPath(nodes: NavigationNode[]): NavigationNode[] {
  return nodes.filter((node, index) => index === 0 || nodes[index - 1].id !== node.id)
}

export function findNavigationPath(graph: OfficeNavigationGraph, fromNodeId: string, toNodeId: string): NavigationNode[] {
  const start = getNavigationNode(graph, fromNodeId)
  const target = getNavigationNode(graph, toNodeId)
  if (!start || !target) return []
  if (start.id === target.id) return [start]

  const targetRoute = Object.values(graph.roomBranches).find((route) =>
    route.standPoint.id === target.id ||
    (target.kind === 'safe-dock' && target.roomId === route.roomId)
  )
  if (!targetRoute) {
    return graph.mainLoop
  }

  const sourceRoute = Object.values(graph.roomBranches).find((route) =>
    route.standPoint.id === start.id ||
    route.doorInside.id === start.id ||
    route.doorOutside.id === start.id
  )
  const sourceLoopNode = sourceRoute
    ? getNavigationNode(graph, sourceRoute.mainLoopNodeId)
    : undefined
  const startLoopNode = graph.mainLoop.some((node) => node.id === start.id)
    ? start
    : sourceLoopNode
  if (!startLoopNode) return []
  const startIndex = graph.mainLoop.findIndex((node) => node.id === startLoopNode.id)
  const targetIndex = graph.mainLoop.findIndex((node) => node.id === targetRoute.mainLoopNodeId)
  if (startIndex < 0 || targetIndex < 0) return []

  const clockwise: NavigationNode[] = []
  for (let i = startIndex; ; i = (i + 1) % graph.mainLoop.length) {
    clockwise.push(graph.mainLoop[i])
    if (i === targetIndex) break
  }
  const counterClockwise: NavigationNode[] = []
  for (let i = startIndex; ; i = (i - 1 + graph.mainLoop.length) % graph.mainLoop.length) {
    counterClockwise.push(graph.mainLoop[i])
    if (i === targetIndex) break
  }
  const loopPath = clockwise.length <= counterClockwise.length ? clockwise : counterClockwise
  const exitPath: NavigationNode[] = sourceRoute && sourceLoopNode && start.id !== sourceLoopNode.id
    ? [
        ...(sourceRoute.standPoint.id === start.id ? [sourceRoute.doorInside] : []),
        ...(
          sourceRoute.standPoint.id === start.id || sourceRoute.doorInside.id === start.id
            ? [sourceRoute.doorOutside]
            : []
        ),
        sourceLoopNode,
      ]
    : []
  const entryPath: NavigationNode[] = targetRoute.roomId === sourceRoute?.roomId
    ? []
    : [
        targetRoute.doorOutside,
        targetRoute.doorInside,
        target,
      ]
  return dedupeNavigationPath([
    start,
    ...exitPath,
    ...loopPath,
    ...entryPath,
  ])
}
