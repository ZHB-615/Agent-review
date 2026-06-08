import { TILE_SIZE, MATRIX_EFFECT_DURATION, CharacterState, Direction, TileType } from '../types'
import {
  HUE_SHIFT_MIN_DEG,
  HUE_SHIFT_RANGE_DEG,
  WAITING_BUBBLE_DURATION_SEC,
  DISMISS_BUBBLE_FAST_FADE_SEC,
  INACTIVE_SEAT_TIMER_MIN_SEC,
  INACTIVE_SEAT_TIMER_RANGE_SEC,
  AUTO_ON_FACING_DEPTH,
  AUTO_ON_SIDE_DEPTH,
  CHARACTER_SITTING_OFFSET_PX,
  CHARACTER_HIT_HALF_WIDTH,
  CHARACTER_HIT_HEIGHT,
} from '../constants'
import type {
  Character,
  HospitalWorkflowCourier,
  HospitalWorkflowCollectInteraction,
  HospitalWorkflowEvent,
  HospitalWorkflowSourceRoomKey,
  Seat,
  FurnitureInstance,
  TileType as TileTypeVal,
  OfficeLayout,
  PlacedFurniture,
} from '../types'
import { createCharacter, updateCharacter } from './characters'
import { CHARACTER_PALETTES, getAvailableCharacterVariantCount } from '../sprites/spriteData'
import { matrixEffectSeeds } from './matrixEffect'
import { isWalkable, getWalkableTiles, findPath } from '../layout/tileMap'
import {
  createDefaultLayout,
  layoutToTileMap,
  layoutToFurnitureInstances,
  layoutToSeats,
  getBlockedTiles,
  getInteractionPoints,
  getDoorwayTiles,
} from '../layout/layoutSerializer'
import type { InteractionPoint } from '../layout/layoutSerializer'
import { getCatalogEntry, getOnStateType } from '../layout/furnitureCatalog'
import { BugSystem } from '../bugs/bugSystem'
import { BUG_DEFAULT_COUNT } from '../bugs/config'
import type { BugEntity } from '../bugs/types'
import { pickWorkPointForRoom, pickWorkPointForTool, type RoomId } from '../rooms/roomRegistry'
import { getOfficeTheme, type OfficeTheme } from '../themes/officeThemes'
import {
  findNavigationPath,
  getNavigationNodes,
  pickCustomSafeDock,
  pickRoleSafeDock,
  type NavigationNode,
  type OfficeNavigationGraph,
  type NavigationRoomId,
} from '../navigation/officeNavigation'
import {
  findNearestAgentWalkablePoint,
  findNearestFootprintWalkablePoint,
  findFootprintRegionPath,
  findLocalAgentPatrolTarget,
  findRegionPath,
  findWaypointPath,
  isAgentPathWalkable,
  isAgentPointWalkable,
  isFootprintPathWalkable,
  resolveMapPath,
  resolveCustomMapPath,
  resolveSemanticDock,
} from '../map/officeMapRuntime'
import { advanceInteraction, createHospitalInteraction } from './interactions'
import { advanceAnimationPhase } from './animation'
import { advancePointMotion } from './motion'
import { LEGACY_AGENT_PROFILE_ROLE_KEYS, resolveAgentVisualRoleKey, type AgentVisualRoleKey } from '../agentVisualProfile.ts'

const CODE_SNIPPET_LIFETIME = 5.5 // seconds
const CODE_SNIPPET_SPAWN_RATE = 0.6 // per second
const SRE_BLACKWORD_SPAWN_RATE = 3.2 // per second
const PHOTO_COMMENT_LIFETIME = 4.0 // seconds
const PHOTO_COMMENT_SPAWN_RATE = 2.5 // per second
const LOBSTER_RAGE_DURATION_SEC = 10
const LOBSTER_BUBBLE_LIFETIME_SEC = 0.8
const LOBSTER_BUBBLE_SPAWN_RATE = 12
const LOBSTER_HIT_RADIUS_PX = 6
const HOSPITAL_WORKFLOW_SPEED_PX_PER_SEC = 135
const HOSPITAL_WORKFLOW_WALK_ANIMATION_PIXELS_PER_CYCLE = 44
const HOSPITAL_WORKFLOW_HANDOFF_SEC = 2.4
const HOSPITAL_WORKFLOW_DEMO_DISPATCH_COOLDOWN_SEC = 3.2
const HOSPITAL_WORKFLOW_MAX_ACTIVE_DELIVERIES = 1
const HOSPITAL_WORKFLOW_COURIER_SAFE_RADIUS_PX = 0
type HospitalWorkflowCourierState = HospitalWorkflowCourier['state']

interface HospitalWorkflowRoomConfig {
  key: HospitalWorkflowSourceRoomKey
  waypointId: string
  home: { x: number; y: number; nodeId: string }
  collect: Array<{ x: number; y: number; nodeId: string; label: string; interaction: HospitalWorkflowCollectInteraction; face?: Direction }>
  demoRouteToMain: Array<{ x: number; y: number; nodeId: string }>
  demoPayloads: string[]
}

const HOSPITAL_WORKFLOW_TARGET_MAIN = {
  targetRoleKey: 'main',
  targetRoomKey: 'main-diagnosis',
  handoff: { x: 610, y: 760, nodeId: 'hospital-workflow-main-handoff' },
} as const

const HOSPITAL_WORKFLOW_ROOMS: HospitalWorkflowRoomConfig[] = [
  {
    key: 'imaging',
    waypointId: 'imaging-door-inside',
    home: { x: 2260, y: 560, nodeId: 'hospital-workflow-imaging-home' },
    collect: [
      { x: 2320, y: 560, nodeId: 'hospital-workflow-imaging-review', label: '影像复核', interaction: 'screen', face: Direction.UP },
      { x: 2200, y: 560, nodeId: 'hospital-workflow-imaging-console', label: '扫描摘要', interaction: 'screen', face: Direction.UP },
      { x: 2360, y: 560, nodeId: 'hospital-workflow-imaging-screen', label: '片源整理', interaction: 'screen', face: Direction.UP },
      { x: 2090, y: 520, nodeId: 'hospital-workflow-imaging-gantry', label: '设备状态', interaction: 'device', face: Direction.RIGHT },
      { x: 2490, y: 520, nodeId: 'hospital-workflow-imaging-film', label: '片源归档', interaction: 'chart', face: Direction.LEFT },
    ],
    demoRouteToMain: [
      { x: 2480, y: 820, nodeId: 'hospital-workflow-imaging-door-right' },
      { x: 2380, y: 910, nodeId: 'hospital-workflow-imaging-hall-right' },
      { x: 2050, y: 920, nodeId: 'hospital-workflow-imaging-hall-entry' },
      { x: 1700, y: 920, nodeId: 'hospital-workflow-upper-hall-right' },
      { x: 1320, y: 920, nodeId: 'hospital-workflow-upper-hall-mid' },
      { x: 930, y: 920, nodeId: 'hospital-workflow-upper-hall-left' },
      { x: 760, y: 850, nodeId: 'hospital-workflow-general-door' },
      { x: 700, y: 780, nodeId: 'hospital-workflow-general-room-entry' },
    ],
    demoPayloads: ['影像结果', '肺部片已回传', '扫描摘要'],
  },
  {
    key: 'lab',
    waypointId: 'lab-door-inside',
    home: { x: 3019, y: 571, nodeId: 'hospital-workflow-lab-home' },
    collect: [
      { x: 3079, y: 571, nodeId: 'hospital-workflow-lab-sample', label: '检验摘要', interaction: 'sample', face: Direction.UP },
      { x: 2959, y: 571, nodeId: 'hospital-workflow-lab-bench', label: '样本完成', interaction: 'sample', face: Direction.UP },
      { x: 2860, y: 560, nodeId: 'hospital-workflow-lab-rack', label: '试剂核对', interaction: 'shelf', face: Direction.UP },
      { x: 3180, y: 560, nodeId: 'hospital-workflow-lab-device', label: '仪器读数', interaction: 'device', face: Direction.UP },
      { x: 2860, y: 640, nodeId: 'hospital-workflow-lab-report', label: '指标复核', interaction: 'chart', face: Direction.RIGHT },
    ],
    demoRouteToMain: [
      { x: 3030, y: 900, nodeId: 'hospital-workflow-lab-door' },
      { x: 2820, y: 920, nodeId: 'hospital-workflow-lab-hall-entry' },
      { x: 2500, y: 920, nodeId: 'hospital-workflow-right-upper-hall' },
      { x: 1900, y: 920, nodeId: 'hospital-workflow-imaging-hall-entry' },
      { x: 1700, y: 920, nodeId: 'hospital-workflow-upper-hall-right' },
      { x: 1320, y: 920, nodeId: 'hospital-workflow-upper-hall-mid' },
      { x: 930, y: 920, nodeId: 'hospital-workflow-upper-hall-left' },
      { x: 760, y: 850, nodeId: 'hospital-workflow-general-door' },
      { x: 700, y: 780, nodeId: 'hospital-workflow-general-room-entry' },
    ],
    demoPayloads: ['检验摘要', '关键指标', '样本完成'],
  },
  {
    key: 'pharmacy',
    waypointId: 'pharmacy-door-inside',
    home: { x: 525, y: 978, nodeId: 'hospital-workflow-pharmacy-home' },
    collect: [
      { x: 465, y: 978, nodeId: 'hospital-workflow-pharmacy-shelf', label: '用药核对', interaction: 'shelf', face: Direction.UP },
      { x: 525, y: 918, nodeId: 'hospital-workflow-pharmacy-counter', label: '药品记录', interaction: 'chart', face: Direction.UP },
      { x: 425, y: 978, nodeId: 'hospital-workflow-pharmacy-stock', label: '库存状态', interaction: 'shelf', face: Direction.UP },
      { x: 680, y: 940, nodeId: 'hospital-workflow-pharmacy-fridge', label: '冷柜复核', interaction: 'device', face: Direction.RIGHT },
      { x: 760, y: 980, nodeId: 'hospital-workflow-pharmacy-register', label: '处方登记', interaction: 'chart', face: Direction.DOWN },
    ],
    demoRouteToMain: [
      { x: 760, y: 980, nodeId: 'hospital-workflow-pharmacy-door' },
      { x: 800, y: 880, nodeId: 'hospital-workflow-pharmacy-hall-entry' },
      { x: 760, y: 850, nodeId: 'hospital-workflow-general-door' },
      { x: 700, y: 780, nodeId: 'hospital-workflow-general-room-entry' },
    ],
    demoPayloads: ['用药核对', '药品记录', '库存状态'],
  },
  {
    key: 'treatment',
    waypointId: 'treatment-door-inside',
    home: { x: 1548, y: 540, nodeId: 'hospital-workflow-treatment-home' },
    collect: [
      { x: 1608, y: 540, nodeId: 'hospital-workflow-treatment-bed', label: '处置记录', interaction: 'chart', face: Direction.UP },
      { x: 1488, y: 540, nodeId: 'hospital-workflow-treatment-cart', label: '治疗方案', interaction: 'device', face: Direction.UP },
      { x: 1628, y: 560, nodeId: 'hospital-workflow-treatment-device', label: '床旁记录', interaction: 'device', face: Direction.RIGHT },
      { x: 1430, y: 520, nodeId: 'hospital-workflow-treatment-monitor', label: '生命体征', interaction: 'screen', face: Direction.UP },
      { x: 1710, y: 520, nodeId: 'hospital-workflow-treatment-supply', label: '器械清点', interaction: 'shelf', face: Direction.LEFT },
    ],
    demoRouteToMain: [
      { x: 1320, y: 780, nodeId: 'hospital-workflow-treatment-door' },
      { x: 1200, y: 900, nodeId: 'hospital-workflow-treatment-hall-entry' },
      { x: 930, y: 920, nodeId: 'hospital-workflow-upper-hall-left' },
      { x: 760, y: 850, nodeId: 'hospital-workflow-general-door' },
      { x: 700, y: 780, nodeId: 'hospital-workflow-general-room-entry' },
    ],
    demoPayloads: ['处置记录', '治疗方案', '床旁记录'],
  },
]

function findHospitalWorkflowCourierPath(
  map: NonNullable<OfficeTheme['mapDefinition']>,
  from: { x: number; y: number; nodeId?: string },
  to: { x: number; y: number; nodeId?: string },
): Array<{ x: number; y: number; nodeId?: string }> {
  const path = findFootprintRegionPath(map, from, to, HOSPITAL_WORKFLOW_COURIER_SAFE_RADIUS_PX)
  if (path.length > 0 && isFootprintPathWalkable(map, [from, ...path], HOSPITAL_WORKFLOW_COURIER_SAFE_RADIUS_PX)) return path
  return []
}

// ── Locale-aware text pools ─────────────────────────────────────────────────
type OfficeLocale = 'zh-TW' | 'zh' | 'en'

const CODE_SNIPPETS_ZH_TW = [
  // JS/TS
  'if (...)', 'else {', 'for (...)', 'return', 'async', 'await', 'try {', 'catch', 'import',
  'const x =', '=> {', '...args', '() => {}', '[...arr]', '{ ...obj }', '===', '?.', '??',
  // Python
  'def fn():', 'self.', 'yield', 'lambda x:', '@decorator', '**kwargs', 'except:', 'raise',
  // LLM / AI
  'prompt:', 'tokens++', 'model.chat()', 'agent.run()', 'stream()', 'tool_use', 'thinking...',
  'chat.completions', 'role: "user"', 'max_tokens=', 'temperature=0.7', 'messages.append()',
  'stop_reason', 'tool_calls[]', 'system_prompt', 'embedding()', 'rag.search()', 'context[]',
  // Prompt snippets
  'You are a...', 'Step by step', 'Let me think', 'In summary:', 'For example:',
  'Please fix...', 'Refactor this', 'Add tests for', 'Explain why', 'Review this PR',
  'Write a func', 'Debug this', 'Optimize the', 'How to impl', 'Best practice',
  'Chain of thought', 'Few-shot:', 'Zero-shot:', 'As an expert', 'Given context:',
  // Dev slang
  'LGTM', 'RTFM', 'WIP', 'FIXME:', 'TODO:', 'HACK:', 'nit:', '// why?!',
  'git push -f', 'npm i npm i', 'works on my💻', 'ship it!',
  '¯\\_(ツ)_/¯', 'seg fault', 'null ptr', '404', 'stack overflow',
  'it compiles!', 'no repro', 'wontfix', 'by design', 'tech debt++',
  'rebase hell', 'merge conflict', '// magic num', 'sudo !!', 'chmod 777',
  'rm  /tmp/*',
  // 台灣工程師行話
  '// 別刪這行', '// 能動就好', '// 不知道為啥能動', '// 下次再說', '// 祖傳程式碼',
  '在嗎？', '已讀不回', '先這樣吧', '回滾！', '又掛了',
  '誰動了我的分支', '這不是bug', '需求又改了', '上線吧', '別碰那個檔案',
  '跑不起來啊', '靠腰，重啟試試', '這是誰寫的垃圾！！！', '誰刪我程式碼了去你的', '又500了', '刪庫跑路再說！！！',
  '這什麼三小需求', '怎麼又改規格', '去你的，為什麼又改', '靠腰，測試又炸了', '噢不，production掛了',
  // OpenClaw CLI
  'openclaw status', 'openclaw gateway start', 'openclaw gateway restart',
  'openclaw logs', 'openclaw doctor', 'openclaw config get',
  'openclaw message send', 'openclaw skills', 'openclaw models', 'openclaw update',
]

const SRE_BLACKWORDS_ZH_TW = [
  '先調整！',
  '先看監控',
  '先看P99',
  '先查閘道日誌',
  '先查日誌紀錄',
  '先重現',
  '限流先開',
  '還好',
  '降載執行',
  '先做降級',
  '先擴容',
  '先擴容頂住',
  '找找文提',
  '先重啟試試',
  '先重啟閘道',
  '先保SLA',
  '先止血',
  '核心鏈路優先',
  '非核心先降級',
  '觀察流量',
  '開灰度觀察',
  '先斷開故障節點',
  '先摘流壞實例',
  '熔斷值再收緊',
  '重試風暴了',
  '依賴超時傳染了',
  '執行緒池爆了',
  '連線池見底了',
  '快取擊穿了',
  '快取雪崩了',
  'DB抖了',
  'MQ堆積了',
  '閘道扛不住了',
  '上游在抖',
  '下游撐不住了',
  '觀察錯誤率',
  '觀察超時率',
  '抓出回應慢的',
  'RT飆了',
  'error budget快打穿了',
  '先叫值班同學',
  '先通知業務端',
  '先發故障通告',
  '記錄時間線，後面盤點',
  '警報風暴來了',
  '開戰情室',
  '恢復中...',
  'SLA 要頂住',
  'MTTR 壓下來',
  '這波別炸',
]

const PHOTO_COMMENTS_ZH_TW = [
  '這張讚！', '構圖超棒', '光線好美', '色調很舒服', '學習了',
  '出片了！', '桌布等級', '大片既視感', '這質感絕了', '散景好美',
  '焦段選得好', '拍出了情緒', '太有電影感了', '超有氛圍',
  '這光太絕了！！！', '這光太絕了！！！', '這光太絕了！！！',
  '這光太絕了！！！', '這光太絕了！！！',
  '不愧是台灣之光', '這是決定性瞬間！！！', '這個構圖絕了！',
]

const CODE_SNIPPETS_ZH = [
  // JS/TS
  'if (...)', 'else {', 'for (...)', 'return', 'async', 'await', 'try {', 'catch', 'import',
  'const x =', '=> {', '...args', '() => {}', '[...arr]', '{ ...obj }', '===', '?.', '??',
  // Python
  'def fn():', 'self.', 'yield', 'lambda x:', '@decorator', '**kwargs', 'except:', 'raise',
  // LLM / AI
  'prompt:', 'tokens++', 'model.chat()', 'agent.run()', 'stream()', 'tool_use', 'thinking...',
  'chat.completions', 'role: "user"', 'max_tokens=', 'temperature=0.7', 'messages.append()',
  'stop_reason', 'tool_calls[]', 'system_prompt', 'embedding()', 'rag.search()', 'context[]',
  // Prompt snippets
  'You are a...', 'Step by step', 'Let me think', 'In summary:', 'For example:',
  'Please fix...', 'Refactor this', 'Add tests for', 'Explain why', 'Review this PR',
  'Write a func', 'Debug this', 'Optimize the', 'How to impl', 'Best practice',
  'Chain of thought', 'Few-shot:', 'Zero-shot:', 'As an expert', 'Given context:',
  // Dev slang
  'LGTM', 'RTFM', 'WIP', 'FIXME:', 'TODO:', 'HACK:', 'nit:', '// why?!',
  'git push -f', 'rm -rf node_', 'npm i npm i', 'works on my💻', 'ship it!',
  '¯\\_(ツ)_/¯', 'seg fault', 'null ptr', '404', 'stack overflow',
  'it compiles!', 'no repro', 'wontfix', 'by design', 'tech debt++',
  'rebase hell', 'merge conflict', '// magic num', 'sudo !!', 'chmod 777',
    'rm  /tmp/*', 
  // 中文程序员黑话
  '// 别删这行', '// 能跑就行', '// 不知道为啥能跑', '// 下次再改', '// 祖传代码',
  '在吗？', '已读不回', '先这样吧', '回滚！', '又挂了',
  '谁动了我的分支', '这不是bug', '需求又变了', '上线吧', '别碰那个文件',
  '跑不起来啊', '重启试试', '这是谁写的屎山！！！', '谁删我代码了？？？tmd', '又500了', '删库跑路再说！！！',
  // OpenClaw CLI
  'openclaw status', 'openclaw gateway start', 'openclaw gateway restart',
  'openclaw logs', 'openclaw doctor', 'openclaw config get',
  'openclaw message send', 'openclaw skills', 'openclaw models', 'openclaw update',
]

const SRE_BLACKWORDS_ZH = [
  '先止血！',
  '先看监控',
  '先看P99',
  '先查网关日志',
  '先查日志',
  '先复现',
  '限流先开',
  '熔断先上',
  '先熔断',
  '降级保命',
  '做降级保核心链路',
  '先扩容',
  '先扩容顶住',
  '先回滚',
  '先重启试试',
  '先重启网关',
  '先保SLA',
  '先兜底',
  '核心链路优先',
  '非核心先降级',
  '流量削峰',
  '开灰度观察',
  '先旁路故障节点',
  '先摘流坏实例',
  '熔断阈值再收紧',
  '重试风暴了',
  '依赖超时传染了',
  '线程池爆了',
  '连接池见底了',
  '缓存击穿了',
  '缓存雪崩了',
  'DB抖了',
  'MQ堆积了',
  '网关扛不住了',
  '上游在抖',
  '下游背压了',
  '观察错误率',
  '观察超时率',
  '抓慢请求',
  'RT飙了',
  'error budget快打穿了',
  '先拉值班同学',
  '先同步业务方预期',
  '先发故障通告',
  '记录时间线，后面复盘',
  '告警风暴来了',
  '开战情室',
  '恢复中...',
  'SLA 要顶住',
  'MTTR 压下来',
  '这波别炸',
]

const PHOTO_COMMENTS_ZH = [
  '毒！', '毒德大学', '德味！', '刀锐奶化', '空气切割感',
  '氛围感拉满', '这光太绝了', '构图教科书', '色彩太舒服了', '学习了',
  '出片了！', '壁纸级', '大片既视感', '这质感绝了', '奶油焦外',
  '焦段选得好', '拍出了情绪', '太有电影感了',
  '德味、毒、大师、学习了！！！', '德味、毒、大师、学习了！！！', '德味、毒、大师、学习了！！！',
  '德味、毒、大师、学习了！！！', '德味、毒、大师、学习了！！！',
  '不愧是中国布列松', '这是决定性瞬间！！！', '这个复杂构图绝了！',
]

const CODE_SNIPPETS_EN = [
  // JS/TS
  'if (...)', 'else {', 'for (...)', 'return', 'async', 'await', 'try {', 'catch', 'import',
  'const x =', '=> {', '...args', '() => {}', '[...arr]', '{ ...obj }', '===', '?.', '??',
  // Python
  'def fn():', 'self.', 'yield', 'lambda x:', '@decorator', '**kwargs', 'except:', 'raise',
  // LLM / AI
  'prompt:', 'tokens++', 'model.chat()', 'agent.run()', 'stream()', 'tool_use', 'thinking...',
  'chat.completions', 'role: "user"', 'max_tokens=', 'temperature=0.7', 'messages.append()',
  'stop_reason', 'tool_calls[]', 'system_prompt', 'embedding()', 'rag.search()', 'context[]',
  // Prompt snippets
  'You are a...', 'Step by step', 'Let me think', 'In summary:', 'For example:',
  'Please fix...', 'Refactor this', 'Add tests for', 'Explain why', 'Review this PR',
  'Write a func', 'Debug this', 'Optimize the', 'How to impl', 'Best practice',
  'Chain of thought', 'Few-shot:', 'Zero-shot:', 'As an expert', 'Given context:',
  // Dev slang (EN flavor)
  'LGTM', 'RTFM', 'WIP', 'FIXME:', 'TODO:', 'HACK:', 'nit:', '// why?!',
  'git push -f', 'rm -rf node_', 'npm i npm i', 'works on my💻', 'ship it!',
  '¯\\_(ツ)_/¯', 'seg fault', 'null ptr', '404', 'stack overflow',
  'it compiles!', 'no repro', 'wontfix', 'by design', 'tech debt++',
  'rebase hell', 'merge conflict', '// magic num', 'sudo !!', 'chmod 777',
  'have you tried turning it off?', 'undefined is not a function',
  'it was like this when I got here', 'not my code, not my problem',
  'just needs a quick fix', 'we can refactor later', 'deadline is tomorrow',
  'the tests pass locally', 'works in staging!', 'blame git log',
  'rm  /tmp/*',
  // OpenClaw CLI
  'openclaw status', 'openclaw gateway start', 'openclaw gateway restart',
  'openclaw logs', 'openclaw doctor', 'openclaw config get',
  'openclaw message send', 'openclaw skills', 'openclaw models', 'openclaw update',
]

const SRE_BLACKWORDS_EN = [
  'Stop the bleeding!',
  'Check the dashboards',
  'Check P99 latency',
  'Check gateway logs',
  'Check the logs',
  'Reproduce it first',
  'Enable rate limiting',
  'Circuit break it',
  'Initiate circuit break',
  'Degrade gracefully',
  'Protect the critical path',
  'Scale up!',
  'Scale up to hold the load',
  'Roll back now',
  'Restart and see',
  'Restart the gateway',
  'Protect the SLA',
  'Fallback first',
  'Critical path first',
  'Degrade non-critical',
  'Shed the load',
  'Canary deploy',
  'Bypass the bad node',
  'Drain the bad instance',
  'Tighten circuit threshold',
  'Retry storm detected',
  'Timeout is cascading',
  'Thread pool exhausted',
  'Connection pool empty',
  'Cache penetration!',
  'Cache avalanche!',
  'DB is flapping',
  'MQ backlog growing',
  'Gateway overloaded',
  'Upstream is flapping',
  'Downstream back-pressure',
  'Watch error rate',
  'Watch timeout rate',
  'Catch slow requests',
  'RT is spiking',
  'Error budget almost gone',
  'Page the on-call',
  'Sync with stakeholders',
  'Send incident notice',
  'Log the timeline',
  'Alert storm incoming',
  'Open the war room',
  'Recovering...',
  'Hold the SLA',
  'Drive MTTR down',
  "Don\'t let it blow up",
]

const PHOTO_COMMENTS_EN = [
  'Stunning shot!', 'Love the bokeh', 'Perfect lighting', 'Great composition', 'Amazing colors',
  'Wallpaper worthy!', 'Cinematic feel', 'Such atmosphere', 'Beautiful tones', 'Shot of the day!',
  'Incredible depth', 'Mood is perfect', 'Frame it!', 'So filmic', 'Golden hour magic',
  'Rule of thirds nailed', 'Negative space done right', 'The decisive moment!',
  'This is art!!!', 'This is art!!!', 'This is art!!!', 'This is art!!!', 'This is art!!!',
  'Not a photo, a painting!', 'The decisive moment!!!', 'Complex comp, nailed it!',
]

function getCodeSnippets(locale: OfficeLocale): string[] {
  if (locale === 'zh-TW') return CODE_SNIPPETS_ZH_TW
  if (locale === 'en') return CODE_SNIPPETS_EN
  return CODE_SNIPPETS_ZH
}
function getSreBlackwords(locale: OfficeLocale): string[] {
  if (locale === 'zh-TW') return SRE_BLACKWORDS_ZH_TW
  if (locale === 'en') return SRE_BLACKWORDS_EN
  return SRE_BLACKWORDS_ZH
}
function getPhotoComments(locale: OfficeLocale): string[] {
  if (locale === 'zh-TW') return PHOTO_COMMENTS_ZH_TW
  if (locale === 'en') return PHOTO_COMMENTS_EN
  return PHOTO_COMMENTS_ZH
}
function getTempWorkerLabel(locale: OfficeLocale): string {
  if (locale === 'zh-TW') return '臨時工'
  if (locale === 'en') return 'Temp'
  return '临时工'
}
function getGatewaySreLabel(locale: OfficeLocale): string {
  if (locale === 'zh-TW') return '值班工程師'
  if (locale === 'en') return 'On-Call SRE'
  return '值班SRE'
}
const SUBAGENT_PRIORITY_SEAT_IDS = [
  'stool-r1', 'stool-r2', 'stool-r3', 'stool-r4',
  'stool-r5', 'stool-r6', 'stool-r7', 'stool-r8',
] as const
const SUBAGENT_SPAWN_CENTER_COL = 10
const SUBAGENT_SPAWN_CENTER_ROW = 14
const SUBAGENT_RUN_SPEED_MULTIPLIER = 2.8
const GATEWAY_SRE_LABEL = '值班SRE'
type IdlePatrolArea = { minCol: number; maxCol: number; minRow: number; maxRow: number }
const CORE_AGENT_IDLE_PATROL_AREAS: Record<string, IdlePatrolArea[]> = {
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
const CORE_AGENT_IDLE_PATROL_ROUTES: Record<string, Array<{ col: number; row: number }>> = {
  'agent-main-blue': [
    { col: 11, row: 11 },
    { col: 8, row: 11 },
    { col: 6, row: 12 },
    { col: 9, row: 13 },
    { col: 11, row: 18 },
    { col: 14, row: 19 },
    { col: 17, row: 18 },
    { col: 19, row: 13 },
    { col: 13, row: 12 },
    { col: 11, row: 11 },
  ],
  'agent-lounge-blue': [
    { col: 14, row: 19 },
    { col: 17, row: 18 },
    { col: 19, row: 18 },
    { col: 19, row: 13 },
    { col: 17, row: 13 },
    { col: 17, row: 18 },
    { col: 14, row: 19 },
    { col: 11, row: 18 },
    { col: 9, row: 18 },
    { col: 9, row: 14 },
    { col: 11, row: 13 },
    { col: 14, row: 19 },
  ],
  'agent-lab-green': [
    { col: 10, row: 7 },
    { col: 8, row: 7 },
    { col: 8, row: 3 },
    { col: 12, row: 3 },
    { col: 13, row: 6 },
    { col: 12, row: 7 },
    { col: 13, row: 11 },
    { col: 11, row: 11 },
    { col: 10, row: 7 },
  ],
  'agent-build-mech': [
    { col: 18, row: 11 },
    { col: 20, row: 11 },
    { col: 20, row: 7 },
    { col: 20, row: 4 },
    { col: 17, row: 4 },
    { col: 15, row: 4 },
    { col: 17, row: 4 },
    { col: 20, row: 4 },
    { col: 20, row: 11 },
    { col: 18, row: 11 },
    { col: 15, row: 11 },
    { col: 18, row: 11 },
    { col: 20, row: 11 },
    { col: 18, row: 11 },
  ],
  'agent-delivery-blond': [
    { col: 26, row: 17 },
    { col: 28, row: 17 },
    { col: 28, row: 14 },
    { col: 24, row: 14 },
    { col: 20, row: 13 },
    { col: 20, row: 19 },
    { col: 23, row: 19 },
    { col: 23, row: 17 },
    { col: 23, row: 17 },
    { col: 25, row: 17 },
    { col: 26, row: 17 },
  ],
  'agent-delivery-purple': [
    { col: 26, row: 10 },
    { col: 28, row: 12 },
    { col: 28, row: 4 },
    { col: 24, row: 4 },
    { col: 21, row: 3 },
    { col: 21, row: 12 },
    { col: 24, row: 12 },
    { col: 26, row: 10 },
    { col: 24, row: 7 },
    { col: 26, row: 10 },
  ],
}

export type GatewaySreState = 'unknown' | 'healthy' | 'degraded' | 'down'

export interface GatewaySreInfo {
  id: number
  status: GatewaySreState
  error: string | null
  responseMs: number | null
  checkedAt: number | null
}

export class OfficeState {
  layout: OfficeLayout
  tileMap: TileTypeVal[][]
  seats: Map<string, Seat>
  blockedTiles: Set<string>
  furniture: FurnitureInstance[]
  walkableTiles: Array<{ col: number; row: number }>
  interactionPoints: InteractionPoint[]
  doorwayTiles: Array<{ col: number; row: number }>
  characters: Map<number, Character> = new Map()
  selectedAgentId: number | null = null
  cameraFollowId: number | null = null
  hoveredAgentId: number | null = null
  hoveredTile: { col: number; row: number } | null = null
  /** Maps "parentId:toolId" → sub-agent character ID (negative) */
  subagentIdMap: Map<string, number> = new Map()
  /** Reverse lookup: sub-agent character ID → parent info */
  subagentMeta: Map<number, { parentAgentId: number; parentToolId: string }> = new Map()
  private nextSubagentId = -1
  private static CAT_ID = -9999
  private static LOBSTER_ID = -9998
  private static HUNTER_LOBSTER_ID = -9997
  private static GATEWAY_SRE_ID = -9996
  private static FRONTDESK_ID = -9995
  private bugSystem: BugSystem
  private bugWorldWidth: number
  private bugWorldHeight: number
  private gatewaySreStatus: GatewaySreState = 'unknown'
  private gatewaySreError: string | null = null
  private gatewaySreResponseMs: number | null = null
  private gatewaySreCheckedAt: number | null = null
  private locale: OfficeLocale = 'zh'
  private theme: OfficeTheme
  private hospitalWorkflowDemoEnabled = true
  private hospitalWorkflowTargetActive = new Map<string, boolean>([['main', false]])
  private hospitalWorkflowCouriers: HospitalWorkflowCourier[] = []
  private hospitalWorkflowEventQueue: Array<HospitalWorkflowEvent & { source: 'real' }> = []
  private hospitalWorkflowSeenEventKeys = new Set<string>()
  private hospitalWorkflowDispatchTimer = 0
  private hospitalWorkflowImmediateDispatch = false
  private hospitalWorkflowNextId = 1
  private hospitalWorkflowRoomCursor = 0
  private hospitalWorkflowDispatchRoomCursor = 0

  getTheme(): OfficeTheme {
    return this.theme
  }

  getTempWorkerLabel(): string {
    return getTempWorkerLabel(this.locale)
  }

  setHospitalWorkflowDemoEnabled(enabled: boolean): void {
    this.hospitalWorkflowDemoEnabled = enabled
    if (!enabled) {
      this.hospitalWorkflowEventQueue = []
    }
  }

  isHospitalWorkflowDemoEnabled(): boolean {
    return this.hospitalWorkflowDemoEnabled && this.theme.id === 'hospital-office'
  }

  setHospitalWorkflowTargetActive(targetRoleKey: 'main' | string, active: boolean): void {
    const wasActive = this.hospitalWorkflowTargetActive.get(targetRoleKey) === true
    this.hospitalWorkflowTargetActive.set(targetRoleKey, active)
    if (targetRoleKey === 'main' && active && !wasActive) {
      this.hospitalWorkflowImmediateDispatch = true
      this.hospitalWorkflowDispatchTimer = 0
    }
  }

  setHospitalWorkflowMainWorking(working: boolean): void {
    this.setHospitalWorkflowTargetActive('main', working)
    if (!working || this.theme.id !== 'hospital-office' || !this.hospitalWorkflowDemoEnabled) return
    this.ensureHospitalWorkflowCollectors()
    const hasActiveDelivery = this.hospitalWorkflowCouriers.some(courier =>
      courier.state === 'dispatching' || courier.state === 'handoff' || courier.state === 'returning'
    )
    if (hasActiveDelivery) return
    for (let attempt = 0; attempt < HOSPITAL_WORKFLOW_ROOMS.length; attempt += 1) {
      if (this.dispatchHospitalWorkflowCourier()) {
        this.hospitalWorkflowImmediateDispatch = false
        this.hospitalWorkflowDispatchTimer = HOSPITAL_WORKFLOW_DEMO_DISPATCH_COOLDOWN_SEC
        return
      }
    }
  }

  enqueueHospitalWorkflowEvent(event: HospitalWorkflowEvent): void {
    if (this.theme.id !== 'hospital-office') return
    if (this.hospitalWorkflowSeenEventKeys.has(event.key)) return
    this.hospitalWorkflowSeenEventKeys.add(event.key)
    this.hospitalWorkflowEventQueue.push({ ...event, source: 'real' })
  }

  getHospitalWorkflowCouriers(): HospitalWorkflowCourier[] {
    return this.theme.id === 'hospital-office' ? this.hospitalWorkflowCouriers : []
  }

  setLocale(locale: OfficeLocale) {
    this.locale = locale
    // Re-label the SRE character if it exists
    const sre = this.characters.get(OfficeState.GATEWAY_SRE_ID)
    if (sre) sre.label = getGatewaySreLabel(locale)
    // Re-label any temp workers
    for (const [, ch] of this.characters) {
      if (ch.label === '临时工' || ch.label === '臨時工' || ch.label === 'Temp') {
        ch.label = getTempWorkerLabel(locale)
      }
    }
  }

  private buildRuntimeBlockedTiles(furniture: PlacedFurniture[]): Set<string> {
    // Keep right-office stool seats walkable so adding subagent stools
    // does not shrink idle wandering range.
    const nonBlockingSeatTiles = new Set<string>()
    for (const [seatId, seat] of this.seats.entries()) {
      if (!seatId.startsWith('stool-r')) continue
      nonBlockingSeatTiles.add(`${seat.seatCol},${seat.seatRow}`)
    }
    const blocked = getBlockedTiles(furniture, nonBlockingSeatTiles)
    if (this.layout.cols >= this.theme.layout.minCols && this.layout.rows >= this.theme.layout.minRows) {
      // Reference-art mode uses a generated background image. The editable tile
      // map no longer describes the real floor accurately, so use an explicit
      // walkable whitelist derived from the marked passable overlay instead of
      // trying to infer it from furniture.
      for (let r = 0; r < this.layout.rows; r++) {
        for (let c = 0; c < this.layout.cols; c++) {
          blocked.add(`${c},${r}`)
        }
      }
      for (const rect of this.theme.referenceWalkableRects) {
        for (let r = rect.row; r < rect.row + rect.h; r++) {
          for (let c = rect.col; c < rect.col + rect.w; c++) {
            if (c < 0 || c >= this.layout.cols || r < 0 || r >= this.layout.rows) continue
            blocked.delete(`${c},${r}`)
          }
        }
      }
      for (const tile of this.theme.referenceWalkableTiles) {
        blocked.delete(`${tile.col},${tile.row}`)
      }
      for (const rect of this.theme.referenceCollisionRects) {
        for (let r = rect.row; r < rect.row + rect.h; r++) {
          for (let c = rect.col; c < rect.col + rect.w; c++) {
            if (nonBlockingSeatTiles.has(`${c},${r}`)) continue
            blocked.add(`${c},${r}`)
          }
        }
      }
      for (const tile of this.theme.referenceBodyMarginBlockTiles) {
        blocked.add(`${tile.col},${tile.row}`)
      }
    }
    return blocked
  }

  private applyReferenceWalkableTileMap(): void {
    if (this.layout.cols < this.theme.layout.minCols || this.layout.rows < this.theme.layout.minRows) return
    for (const rect of this.theme.referenceWalkableRects) {
      for (let r = rect.row; r < rect.row + rect.h; r++) {
        for (let c = rect.col; c < rect.col + rect.w; c++) {
          if (c < 0 || c >= this.layout.cols || r < 0 || r >= this.layout.rows) continue
          this.tileMap[r][c] = TileType.FLOOR_4
        }
      }
    }
    for (const tile of this.theme.referenceWalkableTiles) {
      if (tile.col < 0 || tile.col >= this.layout.cols || tile.row < 0 || tile.row >= this.layout.rows) continue
      this.tileMap[tile.row][tile.col] = TileType.FLOOR_4
    }
  }

  constructor(layout?: OfficeLayout, locale: OfficeLocale = 'zh', theme: OfficeTheme = getOfficeTheme(undefined)) {
    this.locale = locale
    this.theme = theme
    this.layout = layout || createDefaultLayout()
    this.tileMap = layoutToTileMap(this.layout)
    this.applyReferenceWalkableTileMap()
    this.seats = layoutToSeats(this.layout.furniture)
    this.blockedTiles = this.buildRuntimeBlockedTiles(this.layout.furniture)
    this.furniture = layoutToFurnitureInstances(this.layout.furniture)
    this.walkableTiles = getWalkableTiles(this.tileMap, this.blockedTiles)
    this.interactionPoints = getInteractionPoints(this.layout.furniture, this.tileMap, this.blockedTiles)
    this.doorwayTiles = getDoorwayTiles(this.layout)
    this.spawnCat()
    this.spawnLobster()
    this.spawnHunterLobster()
    this.ensureGatewaySre()
    this.ensureFrontdeskAgent()
    this.bugWorldWidth = this.layout.cols * TILE_SIZE
    this.bugWorldHeight = this.layout.rows * TILE_SIZE
    this.bugSystem = new BugSystem(this.bugWorldWidth, this.bugWorldHeight, BUG_DEFAULT_COUNT)
  }

  /** Rebuild all derived state from a new layout. Reassigns existing characters.
   *  @param shift Optional pixel shift to apply when grid expands left/up */
  rebuildFromLayout(layout: OfficeLayout, shift?: { col: number; row: number }): void {
    this.layout = layout
    this.tileMap = layoutToTileMap(layout)
    this.applyReferenceWalkableTileMap()
    this.seats = layoutToSeats(layout.furniture)
    this.blockedTiles = this.buildRuntimeBlockedTiles(layout.furniture)
    this.rebuildFurnitureInstances()
    this.walkableTiles = getWalkableTiles(this.tileMap, this.blockedTiles)
    this.interactionPoints = getInteractionPoints(layout.furniture, this.tileMap, this.blockedTiles)
    this.doorwayTiles = getDoorwayTiles(layout)

    // Shift character positions when grid expands left/up
    if (shift && (shift.col !== 0 || shift.row !== 0)) {
      for (const ch of this.characters.values()) {
        ch.tileCol += shift.col
        ch.tileRow += shift.row
        ch.x += shift.col * TILE_SIZE
        ch.y += shift.row * TILE_SIZE
        // Clear path since tile coords changed
        ch.path = []
        ch.moveProgress = 0
      }
    }

    // Reassign characters to new seats, preserving existing assignments when possible
    for (const seat of this.seats.values()) {
      seat.assigned = false
    }

    // First pass: try to keep characters at their existing seats
    for (const ch of this.characters.values()) {
      if (ch.isCat || ch.isLobster || ch.isSystemRole) continue
      if (ch.seatId && this.seats.has(ch.seatId)) {
        const seat = this.seats.get(ch.seatId)!
        if (!seat.assigned) {
          seat.assigned = true
          // Snap character to seat position (tileCol/Row rounded for pathfinding, x/y fractional for visual)
          ch.tileCol = Math.round(seat.seatCol)
          ch.tileRow = Math.round(seat.seatRow)
          const cx = seat.seatCol * TILE_SIZE + TILE_SIZE / 2
          const cy = seat.seatRow * TILE_SIZE + TILE_SIZE / 2
          ch.x = cx
          ch.y = cy
          ch.dir = seat.facingDir
          continue
        }
      }
      ch.seatId = null // will be reassigned below
    }

    // Second pass: assign remaining characters to free seats
    for (const ch of this.characters.values()) {
      if (ch.isCat || ch.isLobster || ch.isSystemRole) continue
      if (ch.seatId) continue
      const seatId = this.findFreeSeat()
      if (seatId) {
        this.seats.get(seatId)!.assigned = true
        ch.seatId = seatId
        const seat = this.seats.get(seatId)!
        ch.tileCol = Math.round(seat.seatCol)
        ch.tileRow = Math.round(seat.seatRow)
        ch.x = seat.seatCol * TILE_SIZE + TILE_SIZE / 2
        ch.y = seat.seatRow * TILE_SIZE + TILE_SIZE / 2
        ch.dir = seat.facingDir
      }
    }

    // Relocate any characters that ended up outside bounds or on non-walkable tiles
    for (const ch of this.characters.values()) {
      if (ch.isSystemRole) continue
      if (ch.seatId) continue // seated characters are fine
      if (ch.tileCol < 0 || ch.tileCol >= layout.cols || ch.tileRow < 0 || ch.tileRow >= layout.rows) {
        this.relocateCharacterToWalkable(ch)
      }
    }
  }

  /** Move a character to a random walkable tile */
  private relocateCharacterToWalkable(ch: Character): void {
    if (this.walkableTiles.length === 0) return
    const spawn = this.walkableTiles[Math.floor(Math.random() * this.walkableTiles.length)]
    ch.tileCol = spawn.col
    ch.tileRow = spawn.row
    ch.x = spawn.col * TILE_SIZE + TILE_SIZE / 2
    ch.y = spawn.row * TILE_SIZE + TILE_SIZE / 2
    ch.path = []
    ch.moveProgress = 0
  }

  getLayout(): OfficeLayout {
    return this.layout
  }

  /** Get the blocked-tile key for a character's own seat, or null */
  private ownSeatKey(ch: Character): string | null {
    if (!ch.seatId) return null
    const seat = this.seats.get(ch.seatId)
    if (!seat) return null
    return `${Math.round(seat.seatCol)},${Math.round(seat.seatRow)}`
  }

  /** Temporarily unblock a character's own seat, run fn, then re-block */
  private withOwnSeatUnblocked<T>(ch: Character, fn: () => T): T {
    const key = this.ownSeatKey(ch)
    if (key) this.blockedTiles.delete(key)
    const result = fn()
    if (key) this.blockedTiles.add(key)
    return result
  }

  private findFreeSeat(): string | null {
    for (const [uid, seat] of this.seats) {
      if (!seat.assigned) return uid
    }
    return null
  }

  private getSubagentSpawnCandidates(): Array<{ col: number; row: number }> {
    if (this.walkableTiles.length === 0) return [{ col: 1, row: 1 }]
    const preferred = this.walkableTiles.filter((t) => t.row >= 11)
    const candidates = preferred.length > 0 ? preferred : this.walkableTiles
    const occupied = new Set<string>()
    for (const ch of this.characters.values()) {
      occupied.add(`${ch.tileCol},${ch.tileRow}`)
    }
    const free = candidates.filter((t) => !occupied.has(`${t.col},${t.row}`))
    const source = free.length > 0 ? free : candidates
    return source
      .slice()
      .sort((a, b) => {
        const da = Math.abs(a.col - SUBAGENT_SPAWN_CENTER_COL) + Math.abs(a.row - SUBAGENT_SPAWN_CENTER_ROW)
        const db = Math.abs(b.col - SUBAGENT_SPAWN_CENTER_COL) + Math.abs(b.row - SUBAGENT_SPAWN_CENTER_ROW)
        return da - db
      })
  }

  /**
   * Pick a diverse palette for a new agent based on currently active agents.
   * First round uses each available character variant once (random order).
   * Beyond that, variants
   * repeat in balanced rounds with a random hue shift (≥45°).
   */
  private pickDiversePalette(): { palette: number; hueShift: number } {
    const paletteCount = getAvailableCharacterVariantCount()
    const counts = new Array(paletteCount).fill(0) as number[]
    for (const ch of this.characters.values()) {
      if (ch.isSubagent) continue
      counts[ch.palette % paletteCount]++
    }
    const minCount = Math.min(...counts)
    // Available = variants at the minimum count (least used)
    const available: number[] = []
    for (let i = 0; i < paletteCount; i++) {
      if (counts[i] === minCount) available.push(i)
    }
    const extraVariants = available.filter((index) => index >= CHARACTER_PALETTES.length)
    const preferred = minCount === 0 && extraVariants.length > 0 ? extraVariants : available
    const palette = preferred[Math.floor(Math.random() * preferred.length)]
    // First round (minCount === 0): no hue shift. Subsequent rounds: random ≥45°.
    let hueShift = 0
    if (minCount > 0) {
      hueShift = HUE_SHIFT_MIN_DEG + Math.floor(Math.random() * HUE_SHIFT_RANGE_DEG)
    }
    return { palette, hueShift }
  }

  addAgent(id: number, preferredPalette?: number, preferredHueShift?: number, preferredSeatId?: string, skipSpawnEffect?: boolean, spawnAtDoor?: boolean): void {
    if (this.characters.has(id)) return

    let palette: number
    let hueShift: number
    if (preferredPalette !== undefined) {
      palette = preferredPalette
      hueShift = preferredHueShift ?? 0
    } else {
      const pick = this.pickDiversePalette()
      palette = pick.palette
      hueShift = pick.hueShift
    }

    // Try preferred seat first, then any free seat
    let seatId: string | null = null
    if (preferredSeatId && this.seats.has(preferredSeatId)) {
      const seat = this.seats.get(preferredSeatId)!
      if (!seat.assigned) {
        seatId = preferredSeatId
      }
    }
    if (!seatId) {
      seatId = this.findFreeSeat()
    }

    let ch: Character

    // Spawn at doorway and walk to seat
    if (spawnAtDoor && this.doorwayTiles.length > 0 && seatId) {
      const door = this.doorwayTiles[Math.floor(Math.random() * this.doorwayTiles.length)]
      const seat = this.seats.get(seatId)!
      seat.assigned = true
      ch = createCharacter(id, palette, seatId, null, hueShift)
      ch.tileCol = door.col
      ch.tileRow = door.row
      ch.x = door.col * TILE_SIZE + TILE_SIZE / 2
      ch.y = door.row * TILE_SIZE + TILE_SIZE / 2
      ch.dir = Direction.DOWN
      // Pathfind from door to seat
      const path = findPath(door.col, door.row, Math.round(seat.seatCol), Math.round(seat.seatRow), this.tileMap, this.blockedTiles)
      if (path.length > 0) {
        ch.path = path
        ch.state = CharacterState.WALK
        ch.frame = 0
        ch.frameTimer = 0
      } else {
        // No path — just sit at seat directly
        ch.tileCol = Math.round(seat.seatCol)
        ch.tileRow = Math.round(seat.seatRow)
        ch.x = seat.seatCol * TILE_SIZE + TILE_SIZE / 2
        ch.y = seat.seatRow * TILE_SIZE + TILE_SIZE / 2
        ch.dir = seat.facingDir
        ch.state = CharacterState.TYPE
      }
    } else if (seatId) {
      const seat = this.seats.get(seatId)!
      seat.assigned = true
      ch = createCharacter(id, palette, seatId, seat, hueShift)
    } else {
      // No seats — spawn at random walkable tile
      const spawn = this.walkableTiles.length > 0
        ? this.walkableTiles[Math.floor(Math.random() * this.walkableTiles.length)]
        : { col: 1, row: 1 }
      ch = createCharacter(id, palette, null, null, hueShift)
      ch.x = spawn.col * TILE_SIZE + TILE_SIZE / 2
      ch.y = spawn.row * TILE_SIZE + TILE_SIZE / 2
      ch.tileCol = spawn.col
      ch.tileRow = spawn.row
    }

    if (!skipSpawnEffect) {
      ch.matrixEffect = 'spawn'
      ch.matrixEffectTimer = 0
      ch.matrixEffectSeeds = matrixEffectSeeds()
    }
    this.characters.set(id, ch)
  }

  /** Spawn the office cat at a random walkable tile */
  spawnCat(): void {
    const id = OfficeState.CAT_ID
    if (this.characters.has(id)) return
    const spawn = this.walkableTiles.length > 0
      ? this.walkableTiles[Math.floor(Math.random() * this.walkableTiles.length)]
      : { col: 1, row: 1 }
    const ch = createCharacter(id, 0, null, null, 0)
    ch.isCat = true
    ch.tileCol = spawn.col
    ch.tileRow = spawn.row
    ch.x = spawn.col * TILE_SIZE + TILE_SIZE / 2
    ch.y = spawn.row * TILE_SIZE + TILE_SIZE / 2
    ch.state = CharacterState.IDLE
    ch.wanderTimer = 1 + Math.random() * 3
    this.characters.set(id, ch)
  }

  /** Spawn the office lobster at a random walkable tile */
  spawnLobster(): void {
    const id = OfficeState.LOBSTER_ID
    if (this.characters.has(id)) return
    const spawn = this.walkableTiles.length > 0
      ? this.walkableTiles[Math.floor(Math.random() * this.walkableTiles.length)]
      : { col: 1, row: 1 }
    const ch = createCharacter(id, 0, null, null, 0)
    ch.isLobster = true
    ch.tileCol = spawn.col
    ch.tileRow = spawn.row
    ch.x = spawn.col * TILE_SIZE + TILE_SIZE / 2
    ch.y = spawn.row * TILE_SIZE + TILE_SIZE / 2
    ch.state = CharacterState.IDLE
    ch.wanderTimer = 1 + Math.random() * 3
    this.characters.set(id, ch)
  }

  toggleFirstLobsterRage(): boolean {
    const lobster = this.characters.get(OfficeState.LOBSTER_ID)
    if (!lobster || !lobster.isLobster) return false
    if (lobster.lobsterRageTimer > 0) {
      lobster.lobsterRageTimer = 0
      lobster.lobsterBubbles = []
      return false
    }
    lobster.lobsterRageTimer = LOBSTER_RAGE_DURATION_SEC
    return true
  }

  getFirstLobsterAt(worldX: number, worldY: number): number | null {
    const lobster = this.characters.get(OfficeState.LOBSTER_ID)
    if (!lobster || lobster.matrixEffect === 'despawn') return null
    const cx = lobster.x
    const cy = lobster.y + 2
    const dx = worldX - cx
    const dy = worldY - cy
    const hitR = LOBSTER_HIT_RADIUS_PX
    if (dx * dx + dy * dy <= hitR * hitR) return lobster.id
    return null
  }

  /** Spawn the hunter lobster at a random walkable tile */
  spawnHunterLobster(): void {
    const id = OfficeState.HUNTER_LOBSTER_ID
    if (this.characters.has(id)) return
    const spawn = this.walkableTiles.length > 0
      ? this.walkableTiles[Math.floor(Math.random() * this.walkableTiles.length)]
      : { col: 1, row: 1 }
    const ch = createCharacter(id, 0, null, null, 0)
    ch.isLobster = true
    ch.tileCol = spawn.col
    ch.tileRow = spawn.row
    ch.x = spawn.col * TILE_SIZE + TILE_SIZE / 2
    ch.y = spawn.row * TILE_SIZE + TILE_SIZE / 2
    ch.state = CharacterState.IDLE
    ch.wanderTimer = 1 + Math.random() * 3
    this.characters.set(id, ch)
  }

  ensureGatewaySre(): void {
    const id = OfficeState.GATEWAY_SRE_ID
    if (this.characters.has(id)) return
    const spawn = this.findClosestWalkable(this.theme.gatewaySre.standby.col, this.theme.gatewaySre.standby.row)
    const ch = createCharacter(id, 2, null, null, 0)
    ch.isSystemRole = true
    ch.systemRoleType = 'gateway_sre'
    ch.systemStatus = this.gatewaySreStatus
    ch.agentProfileId = 'agent-infra-operator'
    ch.label = getGatewaySreLabel(this.locale)
    ch.isActive = false
    ch.state = CharacterState.IDLE
    ch.seatId = null
    ch.tileCol = spawn.col
    ch.tileRow = spawn.row
    ch.x = spawn.col * TILE_SIZE + TILE_SIZE / 2
    ch.y = spawn.row * TILE_SIZE + TILE_SIZE / 2
    if (this.theme.mapDefinition) {
      const node = this.theme.mapDefinition.roleDocks.gateway_sre
      if (node) {
        const safeNode = findNearestAgentWalkablePoint(this.theme.mapDefinition, node, 180) ?? node
        ch.x = safeNode.x
        ch.y = safeNode.y
        ch.coordinateSpace = 'reference-image'
      }
    }
    if (!this.theme.mapDefinition && this.theme.navigationGraph) {
      const roomId = this.theme.navigationGraph.roleRoomTargets.gateway_sre
      const node = this.theme.navigationGraph.roomBranches[roomId].standPoint
      ch.x = node.x
      ch.y = node.y
      ch.coordinateSpace = 'reference-image'
    }
    ch.wanderTimer = 60
    ch.matrixEffect = 'spawn'
    ch.matrixEffectTimer = 0
    ch.matrixEffectSeeds = matrixEffectSeeds()
    this.characters.set(id, ch)
  }

  ensureFrontdeskAgent(): void {
    const id = OfficeState.FRONTDESK_ID
    if (this.characters.has(id)) return
    const spawn = this.findClosestWalkable(this.theme.frontdesk.tile.col, this.theme.frontdesk.tile.row)
    const ch = createCharacter(id, 0, null, null, 0)
    ch.isSystemRole = true
    ch.systemRoleType = 'frontdesk'
    ch.agentProfileId = 'agent-frontdesk'
    ch.label = '接待员'
    ch.isActive = false
    ch.state = CharacterState.IDLE
    ch.seatId = null
    ch.tileCol = spawn.col
    ch.tileRow = spawn.row
    ch.x = this.theme.frontdesk.worldCol * TILE_SIZE + TILE_SIZE / 2
    ch.y = this.theme.frontdesk.worldRow * TILE_SIZE + TILE_SIZE / 2
    if (this.theme.mapDefinition) {
      const node = this.theme.mapDefinition.roleDocks.frontdesk
      if (node) {
        const safeNode = findNearestAgentWalkablePoint(this.theme.mapDefinition, node, 180) ?? node
        ch.x = safeNode.x
        ch.y = safeNode.y
        ch.coordinateSpace = 'reference-image'
        ch.state = CharacterState.IDLE
        ch.visualMode = 'standing'
        ch.visualOffsetY = 0
      }
    }
    if (!this.theme.mapDefinition && this.theme.navigationGraph) {
      const roomId = this.theme.navigationGraph.roleRoomTargets.frontdesk
      const node = this.theme.navigationGraph.roomBranches[roomId].standPoint
      ch.x = node.x
      ch.y = node.y
      ch.coordinateSpace = 'reference-image'
      ch.state = CharacterState.IDLE
      ch.visualMode = 'standing'
      ch.visualOffsetY = 0
    }
    ch.dir = Direction.DOWN
    ch.wanderTimer = Number.POSITIVE_INFINITY
    this.characters.set(id, ch)
  }

  updateGatewaySreState(info: {
    status: GatewaySreState
    error?: string | null
    responseMs?: number | null
    checkedAt?: number | null
  }): void {
    const prevStatus = this.gatewaySreStatus
    this.gatewaySreStatus = info.status
    this.gatewaySreError = info.error ?? null
    this.gatewaySreResponseMs = info.responseMs ?? null
    this.gatewaySreCheckedAt = info.checkedAt ?? null
    const ch = this.characters.get(OfficeState.GATEWAY_SRE_ID)
    if (!ch) return
    ch.systemStatus = this.gatewaySreStatus
    if (prevStatus !== info.status) {
      // React immediately when gateway status changes.
      ch.wanderTimer = 0
      if (info.status === 'down') {
        ch.path = []
        ch.moveProgress = 0
      }
    }
  }

  getGatewaySreInfo(): GatewaySreInfo | null {
    const ch = this.characters.get(OfficeState.GATEWAY_SRE_ID)
    if (!ch) return null
    return {
      id: ch.id,
      status: this.gatewaySreStatus,
      error: this.gatewaySreError,
      responseMs: this.gatewaySreResponseMs,
      checkedAt: this.gatewaySreCheckedAt,
    }
  }

  private findClosestWalkable(targetCol: number, targetRow: number): { col: number; row: number } {
    if (this.walkableTiles.length === 0) return { col: 1, row: 1 }
    let best = this.walkableTiles[0]
    let bestDist = Math.abs(best.col - targetCol) + Math.abs(best.row - targetRow)
    for (let i = 1; i < this.walkableTiles.length; i++) {
      const t = this.walkableTiles[i]
      const d = Math.abs(t.col - targetCol) + Math.abs(t.row - targetRow)
      if (d < bestDist) {
        best = t
        bestDist = d
      }
    }
    return best
  }

  private findReachableWorkDestination(
    fromCol: number,
    fromRow: number,
    targetCol: number,
    targetRow: number,
  ): { col: number; row: number; path: Array<{ col: number; row: number }> } | null {
    const candidates = this.walkableTiles
      .map((tile) => ({
        ...tile,
        dist: Math.abs(tile.col - targetCol) + Math.abs(tile.row - targetRow),
      }))
      .filter((tile) => tile.dist <= 5)
      .sort((a, b) => a.dist - b.dist)

    for (const tile of candidates) {
      const path = findPath(fromCol, fromRow, tile.col, tile.row, this.tileMap, this.blockedTiles)
      if (path.length > 0 || (fromCol === tile.col && fromRow === tile.row)) {
        return { col: tile.col, row: tile.row, path }
      }
    }
    return null
  }

  private getGatewaySrePatrolTiles(): Array<{ col: number; row: number }> {
    const infraTiles = this.walkableTiles.filter((tile) => this.theme.gatewaySre.patrolAreas.some((area) =>
      tile.col >= area.minCol &&
      tile.col <= area.maxCol &&
      tile.row >= area.minRow &&
      tile.row <= area.maxRow
    ))
    return infraTiles.length > 0 ? infraTiles : this.walkableTiles
  }

  private getAgentProfileKey(ch: Character): string | null {
    if (ch.agentProfileId) return ch.agentProfileId
    const label = ch.label.toLowerCase()
    if (label.includes('研究')) return 'agent-lab-green'
    if (label.includes('协调') || label.includes('協調')) return 'agent-lounge-blue'
    if (label.includes('构建') || label.includes('構建')) return 'agent-build-mech'
    if (label.includes('写作') || label.includes('寫作')) return 'agent-delivery-blond'
    if (label.includes('测试') || label.includes('測試') || label.includes('验证') || label.includes('驗證')) return 'agent-delivery-purple'
    if (label.includes('main')) return 'agent-main-blue'
    if (label.includes('coordinator')) return 'agent-lounge-blue'
    if (label.includes('researcher')) return 'agent-lab-green'
    if (label.includes('builder') || label.includes('build')) return 'agent-build-mech'
    if (label.includes('writer')) return 'agent-delivery-blond'
    if (label.includes('tester')) return 'agent-delivery-purple'
    if (ch.agentProfileId === 'fallback') return 'fallback'
    return null
  }

  private getAgentRoleKey(ch: Character): AgentVisualRoleKey | null {
    if (ch.systemRoleType === 'gateway_sre') return 'gateway_sre'
    if (ch.systemRoleType === 'frontdesk') return 'frontdesk'
    const explicitRole = resolveAgentVisualRoleKey(ch.agentRoleKey)
    if (explicitRole) return explicitRole
    const profileRole = ch.agentProfileId ? LEGACY_AGENT_PROFILE_ROLE_KEYS[ch.agentProfileId] : null
    if (profileRole) return profileRole
    return null
  }

  private isCustomFallbackAgent(ch: Character): boolean {
    return ch.agentVisualProfileReason?.includes('custom-agent fallback') === true
  }

  private getHospitalInteractionRole(ch: Character): string {
    const roleKey = this.getAgentRoleKey(ch)
    if (roleKey && roleKey !== 'fallback') return roleKey
    const profile = this.getAgentProfileKey(ch) ?? ch.agentProfileId ?? ''
    const label = `${profile} ${ch.label}`.toLowerCase()
    if (ch.systemRoleType === 'gateway_sre') return 'gateway_sre'
    if (ch.systemRoleType === 'frontdesk') return 'frontdesk'
    if (label.includes('coordinator')) return 'coordinator'
    if (label.includes('researcher') || label.includes('研究')) return 'researcher'
    if (label.includes('builder') || label.includes('build') || label.includes('构建') || label.includes('構建')) return 'builder'
    if (label.includes('tester') || label.includes('test') || label.includes('测试') || label.includes('測試') || label.includes('验证') || label.includes('驗證')) return 'tester'
    if (label.includes('writer') || label.includes('write') || label.includes('写作') || label.includes('寫作')) return 'writer'
    if (label.includes('main')) return 'main'
    return 'unknown'
  }

  private updateHospitalInteraction(ch: Character, dt: number): void {
    if (this.theme.id !== 'hospital-office' || ch.isCat || ch.isLobster || ch.isSubagent) {
      ch.activeInteraction = null
      return
    }
    const role = this.getHospitalInteractionRole(ch)
    const state = ch.bubbleType === 'waiting'
      ? 'waiting'
      : ch.state === CharacterState.TYPE
          ? 'working'
          : 'idle'
    const nextInteraction = createHospitalInteraction({
      role,
      state,
      tool: ch.currentTool,
      systemStatus: ch.systemStatus,
    })
    if (!nextInteraction) {
      ch.activeInteraction = null
      return
    }
    if (ch.activeInteraction?.id === nextInteraction.id) {
      ch.activeInteraction = advanceInteraction(ch.activeInteraction, dt)
      return
    }
    ch.activeInteraction = nextInteraction
  }

  private getIdleWalkableTilesForCharacter(ch: Character): Array<{ col: number; row: number }> {
    if (ch.isCat || ch.isLobster || ch.isSystemRole || ch.isSubagent) return this.walkableTiles
    const profileId = this.getAgentProfileKey(ch)
    if (!profileId) return this.walkableTiles
    const areas = this.theme.idlePatrolAreas[profileId] ?? CORE_AGENT_IDLE_PATROL_AREAS[profileId]
    if (!areas) return this.walkableTiles
    const tiles = this.walkableTiles.filter((tile) => areas.some((area) =>
      tile.col >= area.minCol &&
      tile.col <= area.maxCol &&
      tile.row >= area.minRow &&
      tile.row <= area.maxRow
    ))
    return tiles.length > 0 ? tiles : this.walkableTiles
  }

  private getIdlePatrolRouteForCharacter(ch: Character): Array<{ col: number; row: number }> | null {
    const profileId = this.getAgentProfileKey(ch)
    if (!profileId) return null
    const route = this.theme.idlePatrolRoutes[profileId] ?? CORE_AGENT_IDLE_PATROL_ROUTES[profileId]
    if (!route) return null
    const tiles = route.filter((tile) => isWalkable(tile.col, tile.row, this.tileMap, this.blockedTiles))
    return tiles.length > 0 ? tiles : null
  }

  private getGatewaySreRescuePoint(patrolTiles: Array<{ col: number; row: number }>): { col: number; row: number } {
    for (const candidate of this.theme.gatewaySre.rescueCandidates) {
      if (patrolTiles.some((t) => t.col === candidate.col && t.row === candidate.row)) {
        return { col: candidate.col, row: candidate.row }
      }
    }
    return this.findClosestWalkable(2, 14)
  }

  private getGatewaySreDegradedTiles(
    patrolTiles: Array<{ col: number; row: number }>,
    rescuePoint: { col: number; row: number },
  ): Array<{ col: number; row: number }> {
    const nearby = patrolTiles.filter((t) =>
      Math.abs(t.col - rescuePoint.col) + Math.abs(t.row - rescuePoint.row) <= 4
    )
    return nearby.length > 0 ? nearby : patrolTiles
  }

  private forceWalkTo(ch: Character, col: number, row: number): boolean {
    const path = findPath(ch.tileCol, ch.tileRow, col, row, this.tileMap, this.blockedTiles)
    if (path.length === 0) return false
    ch.path = path
    ch.moveProgress = 0
    ch.state = CharacterState.WALK
    ch.frame = 0
    ch.frameTimer = 0
    return true
  }

  private getNavigationRoomForCharacter(ch: Character, tool: string | null): NavigationRoomId {
    const graph = this.theme.navigationGraph
    const roleKey = this.getAgentRoleKey(ch)
    const customDock = graph && this.isCustomFallbackAgent(ch)
      ? pickCustomSafeDock(graph, ch.agentCanonicalId ?? ch.label)
      : null
    if (customDock) return customDock.roomId as NavigationRoomId
    if (ch.preferredRoomId && graph?.rooms[ch.preferredRoomId as NavigationRoomId]) return ch.preferredRoomId as NavigationRoomId
    if (roleKey && roleKey !== 'fallback') return graph?.roleRoomTargets[roleKey] ?? graph?.roleRoomTargets.fallback ?? 'coordinator-command'
    if (roleKey === 'fallback') return graph?.roleRoomTargets.fallback ?? graph?.roleRoomTargets.main ?? 'coordinator-command'
    const label = ch.label.toLowerCase()
    if (label.includes('gateway_sre') || label.includes('sre')) return graph?.roleRoomTargets.gateway_sre ?? 'data-center'
    if (label.includes('coordinator')) return graph?.roleRoomTargets.coordinator ?? 'coordinator-command'
    if (label.includes('researcher') || label.includes('research')) return graph?.roleRoomTargets.researcher ?? 'research-analysis'
    if (label.includes('builder') || label.includes('build')) return graph?.roleRoomTargets.builder ?? 'trading-engineering'
    if (label.includes('writer') || label.includes('write')) return graph?.roleRoomTargets.writer ?? 'report-writing'
    if (label.includes('tester') || label.includes('test')) return graph?.roleRoomTargets.tester ?? 'risk-testing'
    if (label === 'main' || label.includes('main')) return graph?.roleRoomTargets.main ?? 'coordinator-command'
    const profileId = this.getAgentProfileKey(ch)
    if (profileId === 'agent-lounge-blue') return graph?.roleRoomTargets.coordinator ?? 'coordinator-command'
    if (profileId === 'agent-lab-green') return graph?.roleRoomTargets.researcher ?? 'research-analysis'
    if (profileId === 'agent-build-mech') return graph?.roleRoomTargets.builder ?? 'trading-engineering'
    if (profileId === 'agent-delivery-blond') return graph?.roleRoomTargets.writer ?? 'report-writing'
    if (profileId === 'agent-delivery-purple') return graph?.roleRoomTargets.tester ?? 'risk-testing'
    if (profileId === 'agent-main-blue') return graph?.roleRoomTargets.main ?? 'coordinator-command'
    if (profileId === 'agent-infra-operator') return graph?.roleRoomTargets.gateway_sre ?? 'data-center'
    if (profileId === 'fallback') return graph?.roleRoomTargets.fallback ?? graph?.roleRoomTargets.main ?? 'coordinator-command'
    if (tool && /read|grep|glob|search|fetch|analy[sz]e/i.test(tool)) return graph?.roleRoomTargets.researcher ?? 'research-analysis'
    if (tool && /test|lint|verify|check|build/i.test(tool)) return graph?.roleRoomTargets.tester ?? 'risk-testing'
    if (tool && /write|doc|summary|final|report/i.test(tool)) return graph?.roleRoomTargets.writer ?? 'report-writing'
    if (tool && /model|gateway|session|token|provider|server/i.test(tool)) return graph?.roleRoomTargets.gateway_sre ?? 'data-center'
    return graph?.roleRoomTargets.fallback ?? graph?.roleRoomTargets.main ?? 'coordinator-command'
  }

  private getNavigationRoleKeyForCharacter(ch: Character): string | null {
    const roleKey = this.getAgentRoleKey(ch)
    if (roleKey) return roleKey
    const label = ch.label.toLowerCase()
    if (label.includes('gateway_sre') || label.includes('sre')) return 'gateway_sre'
    if (label === 'main' || label.includes('main')) return 'main'
    if (label.includes('coordinator')) return 'coordinator'
    if (label.includes('researcher') || label.includes('research')) return 'researcher'
    if (label.includes('builder') || label.includes('build')) return 'builder'
    if (label.includes('writer') || label.includes('write')) return 'writer'
    if (label.includes('tester') || label.includes('test')) return 'tester'
    const profileId = this.getAgentProfileKey(ch)
    if (profileId === 'agent-main-blue') return 'main'
    if (profileId === 'agent-lounge-blue') return 'coordinator'
    if (profileId === 'agent-lab-green') return 'researcher'
    if (profileId === 'agent-build-mech') return 'builder'
    if (profileId === 'agent-delivery-blond') return 'writer'
    if (profileId === 'agent-delivery-purple') return 'tester'
    if (profileId === 'agent-infra-operator') return 'gateway_sre'
    if (profileId === 'fallback') return 'fallback'
    return this.theme.navigationGraph?.roleRoomTargets.fallback ? 'fallback' : null
  }

  private routeAgentByMapDefinition(ch: Character, tool: string | null): boolean {
    const map = this.theme.mapDefinition
    if (!map) return false

    if (ch.coordinateSpace !== 'reference-image' || !isAgentPointWalkable(map, { x: ch.x, y: ch.y })) {
      this.positionCoreAgentAtMapDock(ch)
    }

    const customKey = ch.agentCanonicalId ?? ch.label
    const roleKey = this.getNavigationRoleKeyForCharacter(ch) ?? this.getMapRoleKeyForTool(tool)
    const from = { x: ch.x, y: ch.y }
    const resolved = this.isCustomFallbackAgent(ch)
      ? resolveCustomMapPath(map, from, customKey)
      : resolveMapPath(map, from, roleKey)
    const localTarget = resolved
      ? null
      : findLocalAgentPatrolTarget(map, from, ch.id + (tool?.length ?? 0))
    const localPath = localTarget ? findRegionPath(map, from, localTarget) : []
    if (!resolved && (localPath.length === 0 || !isAgentPathWalkable(map, [from, ...localPath]))) {
      ch.mapPath = undefined
      ch.navigationPath = undefined
      ch.path = []
      ch.coordinateSpace = 'reference-image'
      if (ch.state === CharacterState.WALK) ch.state = CharacterState.IDLE
      return true
    }

    const targetPoint = resolved?.dock ?? localTarget!
    const targetPath = resolved?.points ?? localPath
    ch.mapPath = targetPath.filter((point) => Math.hypot(point.x - ch.x, point.y - ch.y) > 1)
    ch.navigationPath = undefined
    ch.currentNavigationRoomId = resolved?.dock.id ?? `map:${roleKey}:local`
    ch.coordinateSpace = 'reference-image'
    ch.path = []
    ch.moveProgress = 0
    ch.walkAnimationPhase = 0
    ch.state = ch.mapPath.length > 0 ? CharacterState.WALK : CharacterState.TYPE
    ch.interactionTarget = {
      col: Math.floor(targetPoint.x / TILE_SIZE),
      row: Math.floor(targetPoint.y / TILE_SIZE),
      facingDir: resolved?.dock.facingDir ?? ch.dir,
      furnitureType: `map:${resolved?.dock.id ?? `${roleKey}:local`}`,
      referenceWorldX: targetPoint.x,
      referenceWorldY: targetPoint.y,
    }
    ch.visualMode = resolved?.dock.visualMode ?? 'standing'
    ch.visualOffsetX = resolved?.dock.visualOffsetX ?? 0
    ch.visualOffsetY = resolved?.dock.visualOffsetY ?? 0
    return true
  }

  private positionCoreAgentAtMapDock(ch: Character): boolean {
    const map = this.theme.mapDefinition
    if (!map || ch.isCat || ch.isLobster || ch.isSystemRole || ch.isSubagent) return false

    const roleKey = this.getNavigationRoleKeyForCharacter(ch) ?? 'fallback'
    const customKey = ch.agentCanonicalId ?? ch.label
    const customResolved = this.isCustomFallbackAgent(ch)
      ? resolveCustomMapPath(map, { x: ch.x, y: ch.y }, customKey)
      : null
    const dock = customResolved?.dock ?? resolveSemanticDock(map, roleKey) ?? map.roleDocks[roleKey] ?? map.roleDocks.fallback
    if (!dock) return false
    const safeDock = findNearestAgentWalkablePoint(map, dock, 180)
    if (!safeDock) return false

    ch.seatId = null
    ch.x = safeDock.x
    ch.y = safeDock.y
    ch.tileCol = Math.floor(safeDock.x / TILE_SIZE)
    ch.tileRow = Math.floor(safeDock.y / TILE_SIZE)
    ch.coordinateSpace = 'reference-image'
    ch.currentNavigationRoomId = dock.id
    ch.mapPath = undefined
    ch.navigationPath = undefined
    ch.path = []
    ch.moveProgress = 0
    ch.walkAnimationPhase = 0
    ch.moveSpeedMultiplier = 1
    ch.state = CharacterState.IDLE
    ch.visualMode = dock.visualMode ?? 'standing'
    ch.visualOffsetX = dock.visualOffsetX ?? 0
    ch.visualOffsetY = dock.visualOffsetY ?? 0
    ch.dir = dock.facingDir
    ch.wanderTimer = 1 + Math.random() * 2
    return true
  }

  private routeIdleCoreAgentByMapDefinition(ch: Character, dt: number): boolean {
    const map = this.theme.mapDefinition
    if (!map || ch.isCat || ch.isLobster || ch.isSystemRole || ch.isSubagent) return false

    if (ch.coordinateSpace !== 'reference-image' || !isAgentPointWalkable(map, { x: ch.x, y: ch.y })) {
      return this.positionCoreAgentAtMapDock(ch)
    }

    if (ch.state === CharacterState.WALK && ch.mapPath && ch.mapPath.length > 0) {
      if (!isAgentPathWalkable(map, [{ x: ch.x, y: ch.y }, ...ch.mapPath])) {
        ch.mapPath = undefined
        ch.navigationPath = undefined
        ch.path = []
        ch.state = CharacterState.IDLE
        ch.wanderTimer = 0.25
        return true
      }
      updateCharacter(ch, dt, [], this.seats, this.tileMap, this.blockedTiles, [])
      return true
    }

    ch.wanderTimer -= dt
    if (ch.wanderTimer > 0) return true

    const roleKey = this.getNavigationRoleKeyForCharacter(ch) ?? 'fallback'
    const waypointDocks = new Map(map.waypoints.map((waypoint) => [waypoint.id, waypoint]))
    const expandDockCandidates = (docks: Array<NonNullable<typeof map.roleDocks[string]> | undefined>) =>
      docks.flatMap((dock) => {
        if (!dock) return []
        const linkedWaypoint = dock.waypointId ? waypointDocks.get(dock.waypointId) : null
        return linkedWaypoint
          ? [dock, { ...dock, id: `${dock.id}:waypoint`, x: linkedWaypoint.x, y: linkedWaypoint.y }]
          : [dock]
      })

    const roleDocks = expandDockCandidates([
      ...(map.semanticDocks?.[roleKey] ?? []),
      map.roleDocks[roleKey],
    ])
      .filter((dock): dock is NonNullable<typeof dock> => Boolean(dock))
      .map((dock) => {
        const safePoint = findNearestAgentWalkablePoint(map, dock, 180)
        return safePoint ? { ...dock, x: safePoint.x, y: safePoint.y } : null
      })
      .filter((dock): dock is NonNullable<typeof dock> => Boolean(dock))
      .filter((dock) => isAgentPointWalkable(map, dock))
    const fallbackDocks = roleKey !== 'fallback'
      ? expandDockCandidates([
          ...(map.semanticDocks?.fallback ?? []),
          map.roleDocks.fallback,
        ])
          .filter((dock): dock is NonNullable<typeof dock> => Boolean(dock))
          .map((dock) => {
            const safePoint = findNearestAgentWalkablePoint(map, dock, 180)
            return safePoint ? { ...dock, x: safePoint.x, y: safePoint.y } : null
          })
          .filter((dock): dock is NonNullable<typeof dock> => Boolean(dock))
          .filter((dock) => isAgentPointWalkable(map, dock))
      : []

    const roleCandidates = roleDocks.filter((dock) => Math.hypot(dock.x - ch.x, dock.y - ch.y) > 80)
    const candidates = roleCandidates.length > 0
      ? roleCandidates
      : fallbackDocks.filter((dock) => Math.hypot(dock.x - ch.x, dock.y - ch.y) > 80)
    const target = candidates.length > 0
      ? candidates[Math.abs((ch.idlePatrolIndex ?? ch.id) + ch.id) % candidates.length]
      : null
    if (!target) {
      ch.wanderTimer = 2 + Math.random() * 3
      return true
    }
    const patrolTarget = target

    ch.idlePatrolIndex = ((ch.idlePatrolIndex ?? 0) + 1) % Math.max(1, candidates.length)
    const path = findRegionPath(map, { x: ch.x, y: ch.y }, patrolTarget)
    const localTarget = path.length === 0 || !isAgentPathWalkable(map, [{ x: ch.x, y: ch.y }, ...path])
      ? findLocalAgentPatrolTarget(map, { x: ch.x, y: ch.y }, (ch.idlePatrolIndex ?? 0) + ch.id)
      : null
    const safePath = localTarget ? findRegionPath(map, { x: ch.x, y: ch.y }, localTarget) : path
    if (safePath.length === 0 || !isAgentPathWalkable(map, [{ x: ch.x, y: ch.y }, ...safePath])) {
      ch.wanderTimer = 2 + Math.random() * 3
      return true
    }

    ch.mapPath = safePath
    ch.navigationPath = undefined
    ch.path = []
    ch.coordinateSpace = 'reference-image'
    ch.currentNavigationRoomId = localTarget ? `${patrolTarget.id}:local` : patrolTarget.id
    ch.moveProgress = 0
    ch.walkAnimationPhase = 0
    ch.moveSpeedMultiplier = 0.75
    ch.state = CharacterState.WALK
    ch.visualMode = patrolTarget.visualMode ?? 'standing'
    ch.visualOffsetX = patrolTarget.visualOffsetX ?? 0
    ch.visualOffsetY = patrolTarget.visualOffsetY ?? 0
    ch.interactionTarget = {
      col: Math.floor((localTarget?.x ?? patrolTarget.x) / TILE_SIZE),
      row: Math.floor((localTarget?.y ?? patrolTarget.y) / TILE_SIZE),
      facingDir: patrolTarget.facingDir,
      furnitureType: `map-idle:${localTarget ? `${patrolTarget.id}:local` : patrolTarget.id}`,
      referenceWorldX: localTarget?.x ?? patrolTarget.x,
      referenceWorldY: localTarget?.y ?? patrolTarget.y,
    }
    return true
  }

  private getMapRoleKeyForTool(tool: string | null): string {
    if (tool && /read|grep|glob|search|fetch|analy[sz]e/i.test(tool)) return 'researcher'
    if (tool && /test|lint|verify|check/i.test(tool)) return 'tester'
    if (tool && /build|edit|write|patch|apply/i.test(tool)) return 'builder'
    if (tool && /doc|summary|final|report/i.test(tool)) return 'writer'
    if (tool && /model|gateway|session|token|provider|server/i.test(tool)) return 'gateway_sre'
    return 'fallback'
  }

  private routeAgentByNavigationGraph(ch: Character, tool: string | null): boolean {
    const graph = this.theme.navigationGraph
    if (!graph || this.theme.enableNavigationMovement === false) return false

    const customDock = this.isCustomFallbackAgent(ch)
      ? pickCustomSafeDock(graph, ch.agentCanonicalId ?? ch.label)
      : null
    const roomId = customDock?.roomId as NavigationRoomId | undefined ?? this.getNavigationRoomForCharacter(ch, tool)
    const targetNodeId = customDock?.id ?? pickRoleSafeDock(graph, this.getNavigationRoleKeyForCharacter(ch), roomId)
    const startNode = this.nearestNavigationGraphNode(graph, { x: ch.x, y: ch.y })
    const path = findNavigationPath(graph, startNode.id, targetNodeId)
    if (path.length === 0) return false

    ch.navigationPath = path
      .filter((node) => Math.hypot(node.x - ch.x, node.y - ch.y) > 1)
      .map((node) => ({ x: node.x, y: node.y, nodeId: node.id }))
    ch.currentNavigationRoomId = roomId
    ch.coordinateSpace = 'reference-image'
    ch.path = []
    ch.moveProgress = 0
    ch.walkAnimationPhase = 0
    ch.state = ch.navigationPath.length > 0 ? CharacterState.WALK : CharacterState.TYPE
    const targetNode = path[path.length - 1]
    ch.interactionTarget = {
      col: Math.floor(targetNode.x / TILE_SIZE),
      row: Math.floor(targetNode.y / TILE_SIZE),
      facingDir: Direction.UP,
      furnitureType: `navigation:${roomId}`,
      referenceWorldX: targetNode.x,
      referenceWorldY: targetNode.y,
    }
    ch.visualMode = 'standing'
    ch.visualOffsetX = 0
    ch.visualOffsetY = 0
    return true
  }

  private clearNavigationMovement(ch: Character): void {
    ch.mapPath = undefined
    ch.navigationPath = undefined
    ch.currentNavigationRoomId = undefined
    ch.path = []
    ch.moveProgress = 0
    ch.walkAnimationPhase = 0
  }

  private nearestNavigationGraphNode(graph: OfficeNavigationGraph, point: { x: number; y: number }): NavigationNode {
    let nearest: NavigationNode = graph.mainLoop[0]
    let nearestDist = Number.POSITIVE_INFINITY
    for (const node of getNavigationNodes(graph)) {
      const dist = Math.hypot(node.x - point.x, node.y - point.y)
      if (dist < nearestDist) {
        nearest = node
        nearestDist = dist
      }
    }
    return nearest
  }

  private routeAgentToToolRoom(ch: Character, tool: string | null): void {
    if (ch.isCat || ch.isLobster || ch.isSystemRole || !ch.isActive) return
    if (!tool) {
      this.clearNavigationMovement(ch)
      ch.interactionTarget = null
      return
    }
    if (ch.seatId) {
      const seat = this.seats.get(ch.seatId)
      if (seat) seat.assigned = false
      ch.seatId = null
    }

    if (!this.theme.mapDefinition && this.theme.navigationGraph && this.theme.enableNavigationMovement === false) {
      this.clearNavigationMovement(ch)
      if (ch.state === CharacterState.WALK) ch.state = CharacterState.IDLE
      return
    }

    if (this.routeAgentByMapDefinition(ch, tool)) return
    if (this.theme.mapDefinition) return
    if (this.routeAgentByNavigationGraph(ch, tool)) return

    const preferredRoomId = ch.preferredRoomId as RoomId | undefined
    const profileWorkPoint = this.getProfileWorkPoint(ch)
    const workPoint = profileWorkPoint ?? (preferredRoomId
      ? pickWorkPointForRoom(preferredRoomId, ch.id, tool ?? 'working', this.theme.rooms)
      : pickWorkPointForTool(tool, ch.id, this.theme.rooms))
    const directPath = isWalkable(workPoint.col, workPoint.row, this.tileMap, this.blockedTiles)
      ? this.withOwnSeatUnblocked(ch, () =>
          findPath(ch.tileCol, ch.tileRow, workPoint.col, workPoint.row, this.tileMap, this.blockedTiles)
        )
      : []
    const reachable = isWalkable(workPoint.col, workPoint.row, this.tileMap, this.blockedTiles) &&
      (directPath.length > 0 || (ch.tileCol === workPoint.col && ch.tileRow === workPoint.row))
        ? { col: workPoint.col, row: workPoint.row, path: directPath }
        : this.findReachableWorkDestination(ch.tileCol, ch.tileRow, workPoint.col, workPoint.row)
    if (!reachable) return
    ch.interactionTarget = {
      col: reachable.col,
      row: reachable.row,
      facingDir: workPoint.facingDir,
      furnitureType: `room:${workPoint.roomId}`,
      referenceWorldX: workPoint.referenceWorldX,
      referenceWorldY: workPoint.referenceWorldY,
    }
    ch.visualMode = workPoint.visualMode ?? 'standing'
    ch.visualOffsetX = workPoint.visualOffsetX ?? 0
    ch.visualOffsetY = workPoint.visualOffsetY ?? 0

    if (ch.tileCol === reachable.col && ch.tileRow === reachable.row) {
      ch.path = []
      ch.moveProgress = 0
      ch.state = CharacterState.TYPE
      ch.dir = workPoint.facingDir
      if (workPoint.referenceWorldX !== undefined && workPoint.referenceWorldY !== undefined) {
        ch.x = workPoint.referenceWorldX
        ch.y = workPoint.referenceWorldY
      }
      ch.frame = 0
      ch.frameTimer = 0
      ch.visualMode = workPoint.visualMode ?? 'standing'
      ch.visualOffsetX = workPoint.visualOffsetX ?? 0
      ch.visualOffsetY = workPoint.visualOffsetY ?? 0
      return
    }

    ch.path = reachable.path
    ch.moveProgress = 0
    ch.state = CharacterState.WALK
    ch.frame = 0
    ch.frameTimer = 0
  }

  private updateIdleCoreAgent(ch: Character, dt: number): void {
    if (this.routeIdleCoreAgentByMapDefinition(ch, dt)) return

    const patrolRoute = this.getIdlePatrolRouteForCharacter(ch)
    if (!patrolRoute) {
      this.withOwnSeatUnblocked(ch, () =>
        updateCharacter(ch, dt, this.getIdleWalkableTilesForCharacter(ch), this.seats, this.tileMap, this.blockedTiles, [])
      )
      return
    }

    ch.seatId = null
    ch.interactionTarget = null
    ch.moveSpeedMultiplier = 1
    ch.visualMode = 'standing'
    ch.visualOffsetX = 0
    ch.visualOffsetY = 0

    if (ch.state === CharacterState.WALK) {
      updateCharacter(ch, dt, patrolRoute, this.seats, this.tileMap, this.blockedTiles, [])
      return
    }

    if (ch.idlePatrolIndex === undefined) {
      let nearestIndex = 0
      let nearestDistance = Number.POSITIVE_INFINITY
      for (let i = 0; i < patrolRoute.length; i++) {
        const tile = patrolRoute[i]
        const distance = Math.abs(tile.col - ch.tileCol) + Math.abs(tile.row - ch.tileRow)
        if (distance < nearestDistance) {
          nearestIndex = i
          nearestDistance = distance
        }
      }
      ch.idlePatrolIndex = nearestIndex
      ch.wanderTimer = 0
    }

    ch.wanderTimer -= dt
    if (ch.wanderTimer > 0) return

    for (let attempt = 0; attempt < patrolRoute.length; attempt++) {
      ch.idlePatrolIndex = ((ch.idlePatrolIndex ?? 0) + 1) % patrolRoute.length
      const target = patrolRoute[ch.idlePatrolIndex]
      if (target.col === ch.tileCol && target.row === ch.tileRow) continue
      if (this.forceWalkTo(ch, target.col, target.row)) return
    }

    ch.wanderTimer = 1.5
  }

  private getProfileWorkPoint(ch: Character) {
    const profileId = this.getAgentProfileKey(ch)
    if (!profileId) return undefined
    const match = this.theme.coreAgentWorkPointLabels[profileId]
    if (match) return this.theme.rooms[match.roomId].workPoints.find(point => point.label === match.label)
    return undefined
  }

  spawnAgentAtMeetingSeat(id: number): void {
    const ch = this.characters.get(id)
    if (!ch) return
    if (ch.seatId) {
      const seat = this.seats.get(ch.seatId)
      if (seat) seat.assigned = false
    }
    if (!this.theme.mapDefinition && this.theme.navigationGraph) {
      const graph = this.theme.navigationGraph
      const spawnNode = graph.mainLoop.find((node) => node.id === 'loop-left-top') ?? graph.mainLoop[0]
      ch.seatId = null
      ch.tileCol = Math.floor(spawnNode.x / TILE_SIZE)
      ch.tileRow = Math.floor(spawnNode.y / TILE_SIZE)
      ch.x = spawnNode.x
      ch.y = spawnNode.y
      ch.coordinateSpace = 'reference-image'
      ch.visualOffsetX = 0
      ch.visualOffsetY = 0
      ch.dir = Direction.DOWN
      ch.path = []
      ch.navigationPath = undefined
      ch.moveProgress = 0
      ch.state = CharacterState.IDLE
      ch.wanderTimer = 0.25
      return
    }

    const point = this.theme.meetingSpawnPoints[Math.abs(id) % this.theme.meetingSpawnPoints.length]
    const spawn = isWalkable(point.col, point.row, this.tileMap, this.blockedTiles)
      ? point
      : this.findClosestWalkable(point.col, point.row)
    ch.seatId = null
    ch.tileCol = spawn.col
    ch.tileRow = spawn.row
    ch.x = spawn.col * TILE_SIZE + TILE_SIZE / 2
    ch.y = spawn.row * TILE_SIZE + TILE_SIZE / 2
    ch.visualOffsetX = 0
    ch.visualOffsetY = 0
    ch.dir = point.facingDir
    ch.path = []
    ch.moveProgress = 0
    ch.state = CharacterState.IDLE
    ch.wanderTimer = 0.25
  }

  private updateGatewaySreCharacter(ch: Character, dt: number): void {
    ch.isActive = false
    ch.seatId = null
    ch.systemRoleType = 'gateway_sre'
    ch.systemStatus = this.gatewaySreStatus
    if (this.theme.mapDefinition) {
      this.positionGatewaySreAtMapDock(ch)
      return
    }
    if (!this.theme.mapDefinition && this.theme.navigationGraph) {
      this.positionGatewaySreAtNavigationDataCenter(ch)
      return
    }
    const patrolTiles = this.getGatewaySrePatrolTiles()
    const rescuePoint = this.getGatewaySreRescuePoint(patrolTiles)
    const degradedTiles = this.getGatewaySreDegradedTiles(patrolTiles, rescuePoint)

    if (this.gatewaySreStatus === 'unknown') {
      ch.moveSpeedMultiplier = 1
      ch.visualMode = 'standing'
      ch.visualOffsetX = 0
      ch.visualOffsetY = 0
      ch.path = []
      ch.moveProgress = 0
      ch.state = CharacterState.IDLE
      ch.frame = 0
      ch.frameTimer = 0
      ch.wanderTimer = 5
      return
    }

    if (this.gatewaySreStatus === 'down') {
      ch.moveSpeedMultiplier = 2.2
      const atRescue = ch.tileCol === rescuePoint.col && ch.tileRow === rescuePoint.row
      const last = ch.path[ch.path.length - 1]
      if (!atRescue && (!last || last.col !== rescuePoint.col || last.row !== rescuePoint.row)) {
        this.withOwnSeatUnblocked(ch, () => this.forceWalkTo(ch, rescuePoint.col, rescuePoint.row))
      }
      this.withOwnSeatUnblocked(ch, () =>
        updateCharacter(ch, dt, [rescuePoint], this.seats, this.tileMap, this.blockedTiles, [])
      )
      // Hold at server front and face the server.
      if (ch.tileCol === rescuePoint.col && ch.tileRow === rescuePoint.row) {
        ch.path = []
        ch.moveProgress = 0
        ch.state = CharacterState.TYPE
        ch.visualMode = 'desk'
        ch.visualOffsetX = -8
        ch.visualOffsetY = 8
        ch.frame = 0
        ch.frameTimer = 0
        ch.wanderTimer = 2
        ch.dir = Direction.UP
      }
      return
    }

    ch.moveSpeedMultiplier = this.gatewaySreStatus === 'degraded' ? 1.4 : 0.9
    ch.visualMode = 'standing'
    ch.visualOffsetX = 0
    ch.visualOffsetY = 0
    const scope = this.gatewaySreStatus === 'degraded' ? degradedTiles : patrolTiles
    this.withOwnSeatUnblocked(ch, () =>
      updateCharacter(ch, dt, scope, this.seats, this.tileMap, this.blockedTiles, [])
    )
  }

  private positionGatewaySreAtNavigationDataCenter(ch: Character): void {
    const graph = this.theme.navigationGraph
    if (!graph) return
    const roomId = graph.roleRoomTargets.gateway_sre ?? 'data-center'
    const node = graph.roomBranches[roomId]?.standPoint ?? graph.roomBranches['data-center'].standPoint
    ch.x = node.x
    ch.y = node.y
    ch.tileCol = Math.floor(node.x / TILE_SIZE)
    ch.tileRow = Math.floor(node.y / TILE_SIZE)
    ch.coordinateSpace = 'reference-image'
    ch.currentNavigationRoomId = roomId
    ch.navigationPath = undefined
    ch.path = []
    ch.moveProgress = 0
    ch.moveSpeedMultiplier = 1
    ch.state = this.gatewaySreStatus === 'down' ? CharacterState.TYPE : CharacterState.IDLE
    ch.visualMode = this.gatewaySreStatus === 'down' ? 'desk' : 'standing'
    ch.visualOffsetX = 0
    ch.visualOffsetY = 0
    ch.dir = Direction.UP
    ch.wanderTimer = 60
  }

  private positionGatewaySreAtMapDock(ch: Character): void {
    const dock = this.theme.mapDefinition?.roleDocks.gateway_sre
    if (!dock) return
    const safeDock = findNearestAgentWalkablePoint(this.theme.mapDefinition!, dock, 180) ?? dock
    ch.x = safeDock.x
    ch.y = safeDock.y
    ch.tileCol = Math.floor(safeDock.x / TILE_SIZE)
    ch.tileRow = Math.floor(safeDock.y / TILE_SIZE)
    ch.coordinateSpace = 'reference-image'
    ch.currentNavigationRoomId = dock.id
    ch.mapPath = undefined
    ch.navigationPath = undefined
    ch.path = []
    ch.moveProgress = 0
    ch.walkAnimationPhase = 0
    ch.moveSpeedMultiplier = 1
    ch.state = this.gatewaySreStatus === 'down' ? CharacterState.TYPE : CharacterState.IDLE
    ch.visualMode = this.gatewaySreStatus === 'down' ? 'standing' : 'standing'
    ch.visualOffsetX = 0
    ch.visualOffsetY = 0
    ch.dir = dock.facingDir
    ch.wanderTimer = 60
  }

  private getFirstIdleHumanoid(): Character | null {
    const list = Array.from(this.characters.values())
      .filter(ch => !ch.isCat && !ch.isLobster && !ch.isSystemRole && ch.state === CharacterState.IDLE && ch.matrixEffect !== 'despawn')
      .sort((a, b) => a.id - b.id)
    return list[0] || null
  }

  private faceToward(ch: Character, target: Character): void {
    const dx = target.tileCol - ch.tileCol
    const dy = target.tileRow - ch.tileRow
    if (Math.abs(dx) >= Math.abs(dy)) {
      ch.dir = dx >= 0 ? Direction.RIGHT : Direction.LEFT
    } else {
      ch.dir = dy >= 0 ? Direction.DOWN : Direction.UP
    }
  }

  private spawnLobsterBubble(ch: Character): void {
    let tailX = 0
    let tailY = 0
    if (ch.dir === Direction.RIGHT) tailX = -6
    else if (ch.dir === Direction.LEFT) tailX = 6
    else if (ch.dir === Direction.UP) tailY = 6
    else tailY = -6
    ch.lobsterBubbles.push({
      age: 0,
      x: tailX + (Math.random() - 0.5) * 2.5,
      y: tailY + (Math.random() - 0.5) * 2.5,
    })
  }

  /**
   * Hunter lobster behavior:
   * - No idle humanoid -> default wandering (same as normal lobster)
   * - Has idle humanoid -> follow while staying around half a tile away
   */
  private updateHunterLobster(ch: Character, dt: number, idleTarget: Character | null): void {
    if (!idleTarget) {
      this.withOwnSeatUnblocked(ch, () =>
        updateCharacter(ch, dt, this.walkableTiles, this.seats, this.tileMap, this.blockedTiles, this.interactionPoints)
      )
      return
    }

    const targetDistancePx = TILE_SIZE * 0.5
    const stopDistancePx = TILE_SIZE * 0.45
    const dx = idleTarget.x - ch.x
    const dy = idleTarget.y - ch.y
    const distPx = Math.hypot(dx, dy)

    // Close enough: hold position and face the target.
    if (distPx <= stopDistancePx) {
      ch.path = []
      ch.moveProgress = 0
      ch.state = CharacterState.IDLE
      ch.frame = 0
      ch.frameTimer = 0
      this.faceToward(ch, idleTarget)
      ch.wanderTimer = 60
      this.withOwnSeatUnblocked(ch, () =>
        updateCharacter(ch, dt, this.walkableTiles, this.seats, this.tileMap, this.blockedTiles, this.interactionPoints)
      )
      return
    }

    // If we are already near half-tile distance, hold and face.
    if (Math.abs(distPx - targetDistancePx) <= TILE_SIZE * 0.2) {
      ch.path = []
      ch.moveProgress = 0
      ch.state = CharacterState.IDLE
      ch.frame = 0
      ch.frameTimer = 0
      this.faceToward(ch, idleTarget)
    } else {
      // Repath to target's tile so motion keeps following; we'll stop early at half-tile distance.
      const destination = { col: idleTarget.tileCol, row: idleTarget.tileRow }
      const last = ch.path[ch.path.length - 1]
      const keepsCurrentPath = last && last.col === destination.col && last.row === destination.row
      if (!keepsCurrentPath) {
        const newPath = findPath(ch.tileCol, ch.tileRow, destination.col, destination.row, this.tileMap, this.blockedTiles)
        if (newPath.length > 0) {
          ch.path = newPath
          ch.moveProgress = 0
          ch.state = CharacterState.WALK
          ch.frame = 0
          ch.frameTimer = 0
        }
      }
    }

    // Keep timer high so cat/lobster FSM won't pick a random wander target while tracking.
    ch.wanderTimer = 60
    this.withOwnSeatUnblocked(ch, () =>
      updateCharacter(ch, dt, this.walkableTiles, this.seats, this.tileMap, this.blockedTiles, this.interactionPoints)
    )

    // Clamp after movement so it never catches the idle humanoid.
    const dxAfter = idleTarget.x - ch.x
    const dyAfter = idleTarget.y - ch.y
    const distAfterPx = Math.hypot(dxAfter, dyAfter)
    if (distAfterPx <= stopDistancePx) {
      ch.path = []
      ch.moveProgress = 0
      ch.state = CharacterState.IDLE
      ch.frame = 0
      ch.frameTimer = 0
      this.faceToward(ch, idleTarget)
    }
  }

  removeAgent(id: number): void {
    const ch = this.characters.get(id)
    if (!ch) return
    if (ch.matrixEffect === 'despawn') return // already despawning
    // Free seat and clear selection immediately
    if (ch.seatId) {
      const seat = this.seats.get(ch.seatId)
      if (seat) seat.assigned = false
    }
    if (this.selectedAgentId === id) this.selectedAgentId = null
    if (this.cameraFollowId === id) this.cameraFollowId = null
    // Start despawn animation instead of immediate delete
    ch.matrixEffect = 'despawn'
    ch.matrixEffectTimer = 0
    ch.matrixEffectSeeds = matrixEffectSeeds()
    ch.bubbleType = null
  }

  removeAgentImmediately(id: number): void {
    const ch = this.characters.get(id)
    if (!ch) return
    if (ch.seatId) {
      const seat = this.seats.get(ch.seatId)
      if (seat) seat.assigned = false
    }
    if (this.selectedAgentId === id) this.selectedAgentId = null
    if (this.cameraFollowId === id) this.cameraFollowId = null
    this.characters.delete(id)
  }

  /** Find seat uid at a given tile position, or null */
  getSeatAtTile(col: number, row: number): string | null {
    for (const [uid, seat] of this.seats) {
      if (Math.round(seat.seatCol) === col && Math.round(seat.seatRow) === row) return uid
    }
    return null
  }

  /** Reassign an agent from their current seat to a new seat */
  reassignSeat(agentId: number, seatId: string): void {
    const ch = this.characters.get(agentId)
    if (!ch) return
    // Unassign old seat
    if (ch.seatId) {
      const old = this.seats.get(ch.seatId)
      if (old) old.assigned = false
    }
    // Assign new seat
    const seat = this.seats.get(seatId)
    if (!seat || seat.assigned) return
    seat.assigned = true
    ch.seatId = seatId
    // Pathfind to new seat (unblock own seat tile for this query)
    const path = this.withOwnSeatUnblocked(ch, () =>
      findPath(ch.tileCol, ch.tileRow, Math.round(seat.seatCol), Math.round(seat.seatRow), this.tileMap, this.blockedTiles)
    )
    if (path.length > 0) {
      ch.path = path
      ch.moveProgress = 0
      ch.state = CharacterState.WALK
      ch.frame = 0
      ch.frameTimer = 0
    } else {
      // Already at seat or no path — sit down
      ch.state = CharacterState.TYPE
      ch.dir = seat.facingDir
      ch.frame = 0
      ch.frameTimer = 0
      if (!ch.isActive) {
        ch.seatTimer = INACTIVE_SEAT_TIMER_MIN_SEC + Math.random() * INACTIVE_SEAT_TIMER_RANGE_SEC
      }
    }
  }

  /** Send an agent back to their currently assigned seat */
  sendToSeat(agentId: number): void {
    const ch = this.characters.get(agentId)
    if (!ch || !ch.seatId) return
    const seat = this.seats.get(ch.seatId)
    if (!seat) return
    const path = this.withOwnSeatUnblocked(ch, () =>
      findPath(ch.tileCol, ch.tileRow, Math.round(seat.seatCol), Math.round(seat.seatRow), this.tileMap, this.blockedTiles)
    )
    if (path.length > 0) {
      ch.path = path
      ch.moveProgress = 0
      ch.state = CharacterState.WALK
      ch.frame = 0
      ch.frameTimer = 0
    } else {
      // Already at seat — sit down
      ch.state = CharacterState.TYPE
      ch.dir = seat.facingDir
      ch.frame = 0
      ch.frameTimer = 0
      if (!ch.isActive) {
        ch.seatTimer = INACTIVE_SEAT_TIMER_MIN_SEC + Math.random() * INACTIVE_SEAT_TIMER_RANGE_SEC
      }
    }
  }

  /** Walk an agent to an arbitrary walkable tile (right-click command) */
  walkToTile(agentId: number, col: number, row: number): boolean {
    const ch = this.characters.get(agentId)
    if (!ch || ch.isSubagent) return false
    if (!isWalkable(col, row, this.tileMap, this.blockedTiles)) {
      // Also allow walking to own seat tile (blocked for others but not self)
      const key = this.ownSeatKey(ch)
      if (!key || key !== `${col},${row}`) return false
    }
    const path = this.withOwnSeatUnblocked(ch, () =>
      findPath(ch.tileCol, ch.tileRow, col, row, this.tileMap, this.blockedTiles)
    )
    if (path.length === 0) return false
    ch.path = path
    ch.moveProgress = 0
    ch.state = CharacterState.WALK
    ch.frame = 0
    ch.frameTimer = 0
    return true
  }

  /** Create a sub-agent character with the parent's palette. Returns the sub-agent ID. */
  addSubagent(parentAgentId: number, parentToolId: string): number {
    const key = `${parentAgentId}:${parentToolId}`
    if (this.subagentIdMap.has(key)) return this.subagentIdMap.get(key)!

    const id = this.nextSubagentId--
    const parentCh = this.characters.get(parentAgentId)
    const palette = parentCh ? parentCh.palette : 0
    const hueShift = parentCh ? parentCh.hueShift : 0

    // Find the free seat closest to the parent agent
    const parentCol = parentCh ? parentCh.tileCol : 0
    const parentRow = parentCh ? parentCh.tileRow : 0
    const dist = (c: number, r: number) =>
      Math.abs(c - parentCol) + Math.abs(r - parentRow)

    let bestSeatId: string | null = null
    const availablePrioritySeats = SUBAGENT_PRIORITY_SEAT_IDS.filter((seatId) => {
      const seat = this.seats.get(seatId)
      return !!seat && !seat.assigned
    })
    if (availablePrioritySeats.length > 0) {
      const randomIdx = Math.floor(Math.random() * availablePrioritySeats.length)
      bestSeatId = availablePrioritySeats[randomIdx]
    }
    if (!bestSeatId) {
      let bestDist = Infinity
      for (const [uid, seat] of this.seats) {
        if (!seat.assigned) {
          const d = dist(seat.seatCol, seat.seatRow)
          if (d < bestDist) {
            bestDist = d
            bestSeatId = uid
          }
        }
      }
    }

    let ch: Character
    if (bestSeatId) {
      const seat = this.seats.get(bestSeatId)!
      seat.assigned = true
      ch = createCharacter(id, palette, bestSeatId, null, hueShift)
      ch.moveSpeedMultiplier = SUBAGENT_RUN_SPEED_MULTIPLIER
      const targetCol = Math.round(seat.seatCol)
      const targetRow = Math.round(seat.seatRow)
      const spawnCandidates = this.getSubagentSpawnCandidates()
      let selectedSpawn: { col: number; row: number } | null = null
      let selectedPath: Array<{ col: number; row: number }> = []
      for (const candidate of spawnCandidates) {
        const path = this.withOwnSeatUnblocked(ch, () =>
          findPath(candidate.col, candidate.row, targetCol, targetRow, this.tileMap, this.blockedTiles)
        )
        if (path.length > 0) {
          selectedSpawn = candidate
          selectedPath = path
          break
        }
      }
      if (selectedSpawn && selectedPath.length > 0) {
        ch.tileCol = selectedSpawn.col
        ch.tileRow = selectedSpawn.row
        ch.x = selectedSpawn.col * TILE_SIZE + TILE_SIZE / 2
        ch.y = selectedSpawn.row * TILE_SIZE + TILE_SIZE / 2
        ch.path = selectedPath
        ch.state = CharacterState.WALK
        ch.moveProgress = 0
      } else {
        // Rare fallback: if no candidate has a path, keep old behavior and place at seat.
        ch = createCharacter(id, palette, bestSeatId, seat, hueShift)
      }
    } else {
      // No seats — spawn at closest walkable tile to parent
      let spawn = { col: 1, row: 1 }
      if (this.walkableTiles.length > 0) {
        let closest = this.walkableTiles[0]
        let closestDist = dist(closest.col, closest.row)
        for (let i = 1; i < this.walkableTiles.length; i++) {
          const d = dist(this.walkableTiles[i].col, this.walkableTiles[i].row)
          if (d < closestDist) {
            closest = this.walkableTiles[i]
            closestDist = d
          }
        }
        spawn = closest
      }
      ch = createCharacter(id, palette, null, null, hueShift)
      ch.x = spawn.col * TILE_SIZE + TILE_SIZE / 2
      ch.y = spawn.row * TILE_SIZE + TILE_SIZE / 2
      ch.tileCol = spawn.col
      ch.tileRow = spawn.row
      ch.moveSpeedMultiplier = SUBAGENT_RUN_SPEED_MULTIPLIER
    }
    ch.isSubagent = true
    ch.parentAgentId = parentAgentId
    ch.label = getTempWorkerLabel(this.locale)
    ch.matrixEffect = 'spawn'
    ch.matrixEffectTimer = 0
    ch.matrixEffectSeeds = matrixEffectSeeds()
    this.characters.set(id, ch)

    this.subagentIdMap.set(key, id)
    this.subagentMeta.set(id, { parentAgentId, parentToolId })
    return id
  }

  /** Remove a specific sub-agent character and free its seat */
  removeSubagent(parentAgentId: number, parentToolId: string): void {
    const key = `${parentAgentId}:${parentToolId}`
    const id = this.subagentIdMap.get(key)
    if (id === undefined) return

    const ch = this.characters.get(id)
    if (ch) {
      if (ch.matrixEffect === 'despawn') {
        // Already despawning — just clean up maps
        this.subagentIdMap.delete(key)
        this.subagentMeta.delete(id)
        return
      }
      if (ch.seatId) {
        const seat = this.seats.get(ch.seatId)
        if (seat) seat.assigned = false
      }
      // Start despawn animation — keep character in map for rendering
      ch.matrixEffect = 'despawn'
      ch.matrixEffectTimer = 0
      ch.matrixEffectSeeds = matrixEffectSeeds()
      ch.bubbleType = null
    }
    // Clean up tracking maps immediately so keys don't collide
    this.subagentIdMap.delete(key)
    this.subagentMeta.delete(id)
    if (this.selectedAgentId === id) this.selectedAgentId = null
    if (this.cameraFollowId === id) this.cameraFollowId = null
  }

  /** Remove all sub-agents belonging to a parent agent */
  removeAllSubagents(parentAgentId: number): void {
    const toRemove: string[] = []
    for (const [key, id] of this.subagentIdMap) {
      const meta = this.subagentMeta.get(id)
      if (meta && meta.parentAgentId === parentAgentId) {
        const ch = this.characters.get(id)
        if (ch) {
          if (ch.matrixEffect === 'despawn') {
            // Already despawning — just clean up maps
            this.subagentMeta.delete(id)
            toRemove.push(key)
            continue
          }
          if (ch.seatId) {
            const seat = this.seats.get(ch.seatId)
            if (seat) seat.assigned = false
          }
          // Start despawn animation
          ch.matrixEffect = 'despawn'
          ch.matrixEffectTimer = 0
          ch.matrixEffectSeeds = matrixEffectSeeds()
          ch.bubbleType = null
        }
        this.subagentMeta.delete(id)
        if (this.selectedAgentId === id) this.selectedAgentId = null
        if (this.cameraFollowId === id) this.cameraFollowId = null
        toRemove.push(key)
      }
    }
    for (const key of toRemove) {
      this.subagentIdMap.delete(key)
    }
  }

  removeAllSubagentsImmediately(parentAgentId: number): void {
    const toRemove: string[] = []
    const toDeleteIds: number[] = []
    for (const [key, id] of this.subagentIdMap) {
      const meta = this.subagentMeta.get(id)
      if (!meta || meta.parentAgentId !== parentAgentId) continue
      const ch = this.characters.get(id)
      if (ch?.seatId) {
        const seat = this.seats.get(ch.seatId)
        if (seat) seat.assigned = false
      }
      if (this.selectedAgentId === id) this.selectedAgentId = null
      if (this.cameraFollowId === id) this.cameraFollowId = null
      this.subagentMeta.delete(id)
      toRemove.push(key)
      toDeleteIds.push(id)
    }
    for (const key of toRemove) {
      this.subagentIdMap.delete(key)
    }
    for (const id of toDeleteIds) {
      this.characters.delete(id)
    }
  }

  /** Look up the sub-agent character ID for a given parent+toolId, or null */
  getSubagentId(parentAgentId: number, parentToolId: string): number | null {
    return this.subagentIdMap.get(`${parentAgentId}:${parentToolId}`) ?? null
  }

  setAgentActive(id: number, active: boolean): void {
    const ch = this.characters.get(id)
    if (ch) {
      if (ch.isActive === active) return
      ch.isActive = active
      if (this.getAgentRoleKey(ch) === 'main') {
        this.setHospitalWorkflowTargetActive('main', active)
      }
      if (active) {
        this.routeAgentToToolRoom(ch, ch.currentTool)
      }
      if (!active) {
        // Sentinel -1: signals turn just ended, skip next seat rest timer.
        // Prevents the WALK handler from setting a 2-4 min rest on arrival.
        ch.seatTimer = -1
        ch.activeInteraction = null
        if (ch.bubbleType !== 'permission') {
          ch.bubbleType = null
          ch.bubbleTimer = 0
        }
        this.clearNavigationMovement(ch)
        if (this.positionCoreAgentAtMapDock(ch)) {
          this.rebuildFurnitureInstances()
          return
        }
        ch.state = CharacterState.IDLE
        ch.visualMode = 'standing'
        ch.visualOffsetX = 0
        ch.visualOffsetY = 0
      }
      this.rebuildFurnitureInstances()
    }
  }

  private getHospitalWorkflowRoom(key: HospitalWorkflowSourceRoomKey): HospitalWorkflowRoomConfig {
    return HOSPITAL_WORKFLOW_ROOMS.find(room => room.key === key) ?? HOSPITAL_WORKFLOW_ROOMS[0]!
  }

  private getHospitalWorkflowCollectPoints(room: HospitalWorkflowRoomConfig): HospitalWorkflowRoomConfig['collect'] {
    const configuredStops = this.theme.mapDefinition?.hospitalWorkflowPatrolStops?.[room.key] ?? []
    if (configuredStops.length === 0) return room.collect
    return configuredStops.map((point, index) => {
      const fallback = room.collect[index % room.collect.length] ?? room.collect[0]
      return {
        x: point.x,
        y: point.y,
        nodeId: `hospital-workflow-configured-patrol-${room.key}-${index}`,
        label: fallback?.label ?? '资料整理',
        interaction: fallback?.interaction ?? 'chart',
        face: fallback?.face,
      }
    })
  }

  private directionBetweenWorkflowPoints(fromX: number, fromY: number, toX: number, toY: number): Direction {
    const dx = toX - fromX
    const dy = toY - fromY
    if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? Direction.RIGHT : Direction.LEFT
    return dy >= 0 ? Direction.DOWN : Direction.UP
  }

  private resolveHospitalWorkflowPath(
    from: { x: number; y: number; nodeId?: string },
    to: { x: number; y: number; nodeId?: string },
  ): Array<{ x: number; y: number; nodeId?: string }> {
    if (this.theme.mapDefinition) {
      const path = findHospitalWorkflowCourierPath(this.theme.mapDefinition, from, to)
      if (path.length > 0) return path
      return []
    }
    return []
  }

  private isHospitalWorkflowCourierPathWalkable(points: Array<{ x: number; y: number }>): boolean {
    return Boolean(this.theme.mapDefinition) &&
      isFootprintPathWalkable(this.theme.mapDefinition!, points, HOSPITAL_WORKFLOW_COURIER_SAFE_RADIUS_PX)
  }

  private resolveHospitalWorkflowWaypointPath(
    _room: HospitalWorkflowRoomConfig,
    from: { x: number; y: number; nodeId?: string },
    to: { x: number; y: number; nodeId?: string },
  ): Array<{ x: number; y: number; nodeId?: string }> {
    const map = this.theme.mapDefinition
    if (!map) return []
    const path = findHospitalWorkflowCourierPath(map, from, to)
    return path.length > 0 && isFootprintPathWalkable(map, [from, ...path], HOSPITAL_WORKFLOW_COURIER_SAFE_RADIUS_PX) ? path : []
  }

  private resolveHospitalWorkflowPatrolPath(
    to: { x: number; y: number; nodeId?: string },
  ): Array<{ x: number; y: number; nodeId?: string }> {
    return [{ x: to.x, y: to.y, nodeId: to.nodeId }]
  }

  private ensureHospitalWorkflowCollectors(): void {
    if (this.theme.id !== 'hospital-office' || !this.hospitalWorkflowDemoEnabled) return
    for (const room of HOSPITAL_WORKFLOW_ROOMS) {
      const existing = this.hospitalWorkflowCouriers.find(courier =>
        courier.sourceRoomKey === room.key &&
        (courier.state === 'collecting' || courier.state === 'dispatching' || courier.state === 'handoff' || courier.state === 'returning')
      )
      if (existing) continue
      const collectPoints = this.getHospitalWorkflowCollectPoints(room)
      const collectPoint = collectPoints[0] ?? room.home
      const initialPath = this.resolveHospitalWorkflowPatrolPath(collectPoint)
      this.hospitalWorkflowCouriers.push({
        id: `hospital-workflow-${this.hospitalWorkflowNextId++}`,
        state: 'collecting',
        sourceRoomKey: room.key,
        targetRoleKey: 'main',
        targetRoomKey: HOSPITAL_WORKFLOW_TARGET_MAIN.targetRoomKey,
        source: 'demo',
        payload: collectPoint.label,
        x: room.home.x,
        y: room.home.y,
        dir: Direction.DOWN,
        frame: 0,
        walkAnimationPhase: 0,
        path: initialPath,
        bubbleText: collectPoint.label,
        bubbleTimer: 1.8 + this.hospitalWorkflowRoomCursor * 0.4,
        collectIndex: 0,
        collectPauseTimer: 0.8 + this.hospitalWorkflowRoomCursor * 0.35,
        collectInteraction: collectPoint.interaction,
        spriteId: 'hospital-assistant',
      })
      this.hospitalWorkflowRoomCursor += 1
    }
  }

  private pickHospitalWorkflowRoom(): HospitalWorkflowRoomConfig {
    const room = HOSPITAL_WORKFLOW_ROOMS[this.hospitalWorkflowDispatchRoomCursor % HOSPITAL_WORKFLOW_ROOMS.length]!
    this.hospitalWorkflowDispatchRoomCursor += 1
    return room
  }

  private pickHospitalWorkflowDemoPayload(room: HospitalWorkflowRoomConfig): string {
    const payload = room.demoPayloads[this.hospitalWorkflowRoomCursor % room.demoPayloads.length]
    this.hospitalWorkflowRoomCursor += 1
    return payload ?? '资料已整理'
  }

  private dispatchHospitalWorkflowCourier(event?: HospitalWorkflowEvent & { source: 'real' }): boolean {
    const sourceRoomKey = event?.sourceRoomKey ?? this.pickHospitalWorkflowRoom().key
    const room = this.getHospitalWorkflowRoom(sourceRoomKey)
    const idleCourier = this.hospitalWorkflowCouriers.find(courier => courier.sourceRoomKey === room.key && courier.state === 'collecting')
    const courier = idleCourier ?? {
      id: `hospital-workflow-${this.hospitalWorkflowNextId++}`,
      state: 'collecting' as HospitalWorkflowCourierState,
      sourceRoomKey: room.key,
      targetRoleKey: 'main',
      targetRoomKey: HOSPITAL_WORKFLOW_TARGET_MAIN.targetRoomKey,
      source: 'demo' as const,
      payload: '',
      x: room.home.x,
      y: room.home.y,
      dir: Direction.DOWN,
      frame: 0,
      walkAnimationPhase: 0,
      path: [],
      bubbleText: null,
      bubbleTimer: 0,
      collectIndex: 0,
      collectPauseTimer: 0,
      collectInteraction: undefined,
      spriteId: 'hospital-assistant',
    }
    if (!idleCourier) this.hospitalWorkflowCouriers.push(courier)
    courier.state = 'dispatching'
    courier.targetRoleKey = event?.targetRoleKey ?? 'main'
    courier.targetRoomKey = event?.targetRoomKey ?? HOSPITAL_WORKFLOW_TARGET_MAIN.targetRoomKey
    courier.source = event?.source ?? 'demo'
    courier.payload = event?.text ?? this.pickHospitalWorkflowDemoPayload(room)
    courier.bubbleText = courier.payload
    courier.bubbleTimer = 2.2
    courier.collectPauseTimer = 0
    courier.collectInteraction = undefined
    const configuredRoute = this.theme.mapDefinition?.hospitalWorkflowRoutes?.[room.key] ?? []
    courier.path = configuredRoute.length > 0
      ? configuredRoute.map((point, index) => ({ x: point.x, y: point.y, nodeId: `hospital-workflow-configured-${room.key}-${index}` }))
      : [...room.demoRouteToMain, HOSPITAL_WORKFLOW_TARGET_MAIN.handoff]
    if (courier.path.length === 0) {
      courier.state = 'collecting'
      const collectPoints = this.getHospitalWorkflowCollectPoints(room)
      const collectPoint = collectPoints[0] ?? room.home
      courier.payload = collectPoint.label
      courier.bubbleText = collectPoint.label
      courier.bubbleTimer = 1.2
      this.applyHospitalWorkflowCollectInteraction(courier, collectPoint)
      return false
    }
    return true
  }

  private applyHospitalWorkflowCollectInteraction(
    courier: HospitalWorkflowCourier,
    collectPoint: HospitalWorkflowRoomConfig['collect'][number],
  ): void {
    courier.collectInteraction = collectPoint.interaction
    courier.dir = collectPoint.face ?? courier.dir
  }

  private isHospitalWorkflowMainActuallyActive(): boolean {
    if (this.hospitalWorkflowTargetActive.get('main') === true) return true
    for (const ch of this.characters.values()) {
      if (this.getAgentRoleKey(ch) === 'main' && ch.isActive) return true
    }
    return false
  }

  private advanceHospitalWorkflowCollecting(courier: HospitalWorkflowCourier, dt: number): void {
    const room = this.getHospitalWorkflowRoom(courier.sourceRoomKey)
    const collectPoints = this.getHospitalWorkflowCollectPoints(room)
    if (collectPoints.length === 0) return
    courier.collectPauseTimer = Math.max(0, (courier.collectPauseTimer ?? 0) - dt)
    if (courier.collectPauseTimer > 0) return
    courier.collectIndex = ((courier.collectIndex ?? 0) + 1) % collectPoints.length
    const next = collectPoints[courier.collectIndex]!
    courier.path = this.resolveHospitalWorkflowPatrolPath(next)
    courier.payload = next.label
    courier.bubbleText = next.label
    courier.bubbleTimer = 1.6
    this.applyHospitalWorkflowCollectInteraction(courier, next)
    courier.collectPauseTimer = 1.6 + ((courier.collectIndex ?? 0) % 3) * 0.45
  }

  private advanceHospitalWorkflowCourier(courier: HospitalWorkflowCourier, dt: number): void {
    if (courier.bubbleTimer > 0 && courier.state !== 'handoff') {
      courier.bubbleTimer = Math.max(0, courier.bubbleTimer - dt)
      if (courier.bubbleTimer === 0) courier.bubbleText = null
    }
    if (courier.state === 'handoff') {
      courier.bubbleTimer = Math.max(0, courier.bubbleTimer - dt)
      if (courier.bubbleTimer <= 0) {
        const room = this.getHospitalWorkflowRoom(courier.sourceRoomKey)
        const collectPoints = this.getHospitalWorkflowCollectPoints(room)
        const collectPoint = collectPoints[0] ?? room.home
        courier.state = 'collecting'
        courier.source = 'demo'
        courier.payload = collectPoint.label
        courier.x = room.home.x
        courier.y = room.home.y
        courier.path = this.resolveHospitalWorkflowPatrolPath(collectPoint)
        courier.bubbleText = collectPoint.label
        courier.bubbleTimer = 1.4
        courier.collectIndex = 0
        courier.collectPauseTimer = 0.9
        this.applyHospitalWorkflowCollectInteraction(courier, collectPoint)
      }
      return
    }
    if (courier.path.length === 0) {
      if (courier.state === 'dispatching') {
        courier.state = 'handoff'
        courier.bubbleText = courier.payload
        courier.bubbleTimer = HOSPITAL_WORKFLOW_HANDOFF_SEC
      } else if (courier.state === 'returning') {
        const room = this.getHospitalWorkflowRoom(courier.sourceRoomKey)
        const collectPoints = this.getHospitalWorkflowCollectPoints(room)
        const collectPoint = collectPoints[0] ?? room.home
        const nextPath = this.resolveHospitalWorkflowPatrolPath(collectPoint)
        courier.state = 'collecting'
        courier.source = 'demo'
        courier.payload = collectPoint.label
        courier.bubbleText = collectPoint.label
        courier.bubbleTimer = 1.5
        courier.path = nextPath
        courier.collectIndex = 0
        courier.collectPauseTimer = 0.9
        this.applyHospitalWorkflowCollectInteraction(courier, collectPoint)
      } else if (courier.state === 'collecting') {
        this.advanceHospitalWorkflowCollecting(courier, dt)
      }
      return
    }
    let remainingDt = dt
    let totalMovedPx = 0
    let guard = 0
    while (remainingDt > 0 && courier.path.length > 0 && guard < 6) {
      guard += 1
      const nextPoint = courier.path[0]!
      courier.dir = this.directionBetweenWorkflowPoints(courier.x, courier.y, nextPoint.x, nextPoint.y)
      const beforeX = courier.x
      const beforeY = courier.y
      const movement = advancePointMotion({
        x: courier.x,
        y: courier.y,
        target: nextPoint,
        speedPxPerSec: HOSPITAL_WORKFLOW_SPEED_PX_PER_SEC,
        dt: remainingDt,
        easing: 'linear',
        snapDistancePx: 1.5,
      })
      courier.x = movement.x
      courier.y = movement.y
      totalMovedPx += movement.movedPx
      if (!movement.arrived) break
      courier.x = nextPoint.x
      courier.y = nextPoint.y
      courier.path.shift()
      const consumedDt = HOSPITAL_WORKFLOW_SPEED_PX_PER_SEC > 0
        ? Math.min(remainingDt, Math.hypot(nextPoint.x - beforeX, nextPoint.y - beforeY) / HOSPITAL_WORKFLOW_SPEED_PX_PER_SEC)
        : remainingDt
      remainingDt -= consumedDt
    }
    courier.walkAnimationPhase = advanceAnimationPhase(
      courier.walkAnimationPhase,
      totalMovedPx,
      HOSPITAL_WORKFLOW_WALK_ANIMATION_PIXELS_PER_CYCLE,
    )
    courier.frame = Math.floor(courier.walkAnimationPhase) % 4
  }

  private updateHospitalWorkflowDemo(dt: number): void {
    if (this.theme.id !== 'hospital-office') {
      this.hospitalWorkflowCouriers = []
      return
    }
    if (!this.hospitalWorkflowDemoEnabled) {
      this.hospitalWorkflowCouriers = this.hospitalWorkflowCouriers.filter(courier => courier.state !== 'collecting')
      for (const courier of this.hospitalWorkflowCouriers) this.advanceHospitalWorkflowCourier(courier, dt)
      return
    }
    this.ensureHospitalWorkflowCollectors()
    const mainActive = this.isHospitalWorkflowMainActuallyActive()
    if (mainActive) {
      this.hospitalWorkflowDispatchTimer -= dt
      let activeDeliveries = this.hospitalWorkflowCouriers.filter(courier =>
        courier.state === 'dispatching' || courier.state === 'handoff' || courier.state === 'returning'
      ).length
      const queued = this.hospitalWorkflowEventQueue.shift()
      if (queued && activeDeliveries < HOSPITAL_WORKFLOW_MAX_ACTIVE_DELIVERIES) {
        if (this.dispatchHospitalWorkflowCourier(queued)) activeDeliveries += 1
      }
      if ((this.hospitalWorkflowImmediateDispatch || this.hospitalWorkflowDispatchTimer <= 0) && activeDeliveries < HOSPITAL_WORKFLOW_MAX_ACTIVE_DELIVERIES) {
        for (let attempt = 0; attempt < HOSPITAL_WORKFLOW_ROOMS.length; attempt += 1) {
          if (this.dispatchHospitalWorkflowCourier()) {
            activeDeliveries += 1
            break
          }
        }
        this.hospitalWorkflowImmediateDispatch = false
        this.hospitalWorkflowDispatchTimer = HOSPITAL_WORKFLOW_DEMO_DISPATCH_COOLDOWN_SEC
      }
    } else {
      this.hospitalWorkflowDispatchTimer = 0
      this.hospitalWorkflowImmediateDispatch = false
    }
    for (const courier of this.hospitalWorkflowCouriers) this.advanceHospitalWorkflowCourier(courier, dt)
  }

  /** Rebuild furniture instances with auto-state applied (active agents turn electronics ON) */
  private rebuildFurnitureInstances(): void {
    // Collect tiles where active agents face desks
    const autoOnTiles = new Set<string>()
    for (const ch of this.characters.values()) {
      if (!ch.isActive || !ch.seatId) continue
      const seat = this.seats.get(ch.seatId)
      if (!seat) continue
      // Find the desk tile(s) the agent faces from their seat
      const dCol = seat.facingDir === Direction.RIGHT ? 1 : seat.facingDir === Direction.LEFT ? -1 : 0
      const dRow = seat.facingDir === Direction.DOWN ? 1 : seat.facingDir === Direction.UP ? -1 : 0
      // Check tiles in the facing direction (desk could be 1-3 tiles deep)
      for (let d = 1; d <= AUTO_ON_FACING_DEPTH; d++) {
        const tileCol = seat.seatCol + dCol * d
        const tileRow = seat.seatRow + dRow * d
        autoOnTiles.add(`${tileCol},${tileRow}`)
      }
      // Also check tiles to the sides of the facing direction (desks can be wide)
      for (let d = 1; d <= AUTO_ON_SIDE_DEPTH; d++) {
        const baseCol = seat.seatCol + dCol * d
        const baseRow = seat.seatRow + dRow * d
        if (dCol !== 0) {
          // Facing left/right: check tiles above and below
          autoOnTiles.add(`${baseCol},${baseRow - 1}`)
          autoOnTiles.add(`${baseCol},${baseRow + 1}`)
        } else {
          // Facing up/down: check tiles left and right
          autoOnTiles.add(`${baseCol - 1},${baseRow}`)
          autoOnTiles.add(`${baseCol + 1},${baseRow}`)
        }
      }
    }

    if (autoOnTiles.size === 0) {
      this.furniture = layoutToFurnitureInstances(this.layout.furniture)
      return
    }

    // Build modified furniture list with auto-state applied
    const modifiedFurniture: PlacedFurniture[] = this.layout.furniture.map((item) => {
      const entry = getCatalogEntry(item.type)
      if (!entry) return item
      // Check if any tile of this furniture overlaps an auto-on tile
      for (let dr = 0; dr < entry.footprintH; dr++) {
        for (let dc = 0; dc < entry.footprintW; dc++) {
          if (autoOnTiles.has(`${item.col + dc},${item.row + dr}`)) {
            const onType = getOnStateType(item.type)
            if (onType !== item.type) {
              return { ...item, type: onType }
            }
            return item
          }
        }
      }
      return item
    })

    this.furniture = layoutToFurnitureInstances(modifiedFurniture)
  }

  setAgentTool(id: number, tool: string | null): void {
    const ch = this.characters.get(id)
    if (ch) {
      if (ch.currentTool === tool) return
      ch.currentTool = tool
      if (!tool) {
        ch.activeInteraction = null
        if (ch.bubbleType !== 'permission') {
          ch.bubbleType = null
          ch.bubbleTimer = 0
        }
      }
      this.routeAgentToToolRoom(ch, tool)
    }
  }

  showPermissionBubble(id: number): void {
    const ch = this.characters.get(id)
    if (ch) {
      ch.bubbleType = 'permission'
      ch.bubbleTimer = 0
    }
  }

  clearPermissionBubble(id: number): void {
    const ch = this.characters.get(id)
    if (ch && ch.bubbleType === 'permission') {
      ch.bubbleType = null
      ch.bubbleTimer = 0
    }
  }

  showWaitingBubble(id: number): void {
    const ch = this.characters.get(id)
    if (ch) {
      if (!ch.currentTool) this.routeAgentToToolRoom(ch, 'working')
      ch.bubbleType = 'waiting'
      ch.bubbleTimer = WAITING_BUBBLE_DURATION_SEC
    }
  }

  /** Push an explicit snippet bubble (e.g. subagent session updates). */
  pushCodeSnippet(id: number, text: string): void {
    const ch = this.characters.get(id)
    if (!ch || ch.isCat || ch.isLobster) return
    const compact = text.replace(/\s+/g, ' ').trim()
    if (!compact) return
    ch.codeSnippets.push({
      text: compact.length > 90 ? `${compact.slice(0, 89)}…` : compact,
      age: 0,
      x: (Math.random() - 0.5) * 20,
      y: 0,
    })
    if (ch.codeSnippets.length > 4) {
      ch.codeSnippets = ch.codeSnippets.slice(-4)
    }
  }

  /** Dismiss bubble on click — permission: instant, waiting: quick fade */
  dismissBubble(id: number): void {
    const ch = this.characters.get(id)
    if (!ch || !ch.bubbleType) return
    if (ch.bubbleType === 'permission') {
      ch.bubbleType = null
      ch.bubbleTimer = 0
    } else if (ch.bubbleType === 'waiting') {
      // Trigger immediate fade (0.3s remaining)
      ch.bubbleTimer = Math.min(ch.bubbleTimer, DISMISS_BUBBLE_FAST_FADE_SEC)
    }
  }

  update(dt: number): void {
    this.ensureGatewaySre()
    this.bugSystem.update(dt, this.bugWorldWidth, this.bugWorldHeight)
    this.updateHospitalWorkflowDemo(dt)
    const toDelete: number[] = []
    const firstIdleHumanoid = this.getFirstIdleHumanoid()
    for (const ch of this.characters.values()) {
      // Handle matrix effect animation
      if (ch.matrixEffect) {
        ch.matrixEffectTimer += dt
        if (ch.matrixEffectTimer >= MATRIX_EFFECT_DURATION) {
          if (ch.matrixEffect === 'spawn') {
            // Spawn complete — clear effect, resume normal FSM
            ch.matrixEffect = null
            ch.matrixEffectTimer = 0
            ch.matrixEffectSeeds = []
          } else {
            // Despawn complete — mark for deletion
            toDelete.push(ch.id)
          }
        }
        continue // skip normal FSM while effect is active
      }

      if (ch.id === OfficeState.HUNTER_LOBSTER_ID) {
        this.updateHunterLobster(ch, dt, firstIdleHumanoid)
        continue
      }

      if (ch.systemRoleType === 'gateway_sre') {
        this.updateGatewaySreCharacter(ch, dt)
      } else {
        // Temporarily unblock own seat so character can pathfind to it
        if (!ch.isActive && this.getAgentProfileKey(ch)) {
          this.updateIdleCoreAgent(ch, dt)
        } else {
          this.withOwnSeatUnblocked(ch, () =>
            updateCharacter(ch, dt, this.walkableTiles, this.seats, this.tileMap, this.blockedTiles, this.interactionPoints)
          )
        }
      }

      if (ch.isLobster) {
        if (ch.lobsterRageTimer > 0) {
          ch.lobsterRageTimer = Math.max(0, ch.lobsterRageTimer - dt)
          if (Math.random() < dt * LOBSTER_BUBBLE_SPAWN_RATE) {
            this.spawnLobsterBubble(ch)
          }
        }
        for (const b of ch.lobsterBubbles) b.age += dt
        ch.lobsterBubbles = ch.lobsterBubbles.filter(b => b.age < LOBSTER_BUBBLE_LIFETIME_SEC)
      }

      // Tick bubble timer for waiting bubbles
      if (ch.bubbleType === 'waiting') {
        ch.bubbleTimer -= dt
        if (ch.bubbleTimer <= 0) {
          ch.bubbleType = null
          ch.bubbleTimer = 0
        }
      }

      // Photo comment particles for characters viewing the photograph
      if (ch.isViewingPhoto && ch.state === CharacterState.IDLE && !ch.isCat && !ch.isLobster) {
        for (const pc of ch.photoComments) pc.age += dt
        ch.photoComments = ch.photoComments.filter(pc => pc.age < PHOTO_COMMENT_LIFETIME)
        if (ch.photoComments.length < 2 && Math.random() < dt * PHOTO_COMMENT_SPAWN_RATE) {
          ch.photoComments.push({
            text: getPhotoComments(this.locale)[Math.floor(Math.random() * getPhotoComments(this.locale).length)],
            age: 0,
            x: (Math.random() - 0.5) * 16,
          })
        }
        // Spawn first one immediately
        if (ch.photoComments.length === 0) {
          ch.photoComments.push({
            text: getPhotoComments(this.locale)[Math.floor(Math.random() * getPhotoComments(this.locale).length)],
            age: 0,
            x: (Math.random() - 0.5) * 16,
          })
        }
      } else {
        ch.isViewingPhoto = false
        ch.photoComments = []
      }

      const isSreFirefighting =
        ch.systemRoleType === 'gateway_sre' &&
        ch.systemStatus === 'down' &&
        (ch.state === CharacterState.IDLE || ch.state === CharacterState.TYPE)

      // Code snippet particles:
      // - Working agents: regular coding snippets
      // - Gateway SRE in down state: ops slang ("运维黑话")
      // - Subagent/session-driven snippets can be injected externally via pushCodeSnippet().
      if (!ch.isCat && !ch.isLobster) {
        for (const s of ch.codeSnippets) s.age += dt
        ch.codeSnippets = ch.codeSnippets.filter(s => s.age < CODE_SNIPPET_LIFETIME)
      }

      if (isSreFirefighting && !ch.isCat && !ch.isLobster) {
        if (ch.codeSnippets.length < 3 && Math.random() < dt * SRE_BLACKWORD_SPAWN_RATE) {
          ch.codeSnippets.push({
            text: getSreBlackwords(this.locale)[Math.floor(Math.random() * getSreBlackwords(this.locale).length)],
            age: 0,
            x: (Math.random() - 0.5) * 14,
            y: 0,
          })
        }
      } else if (ch.isActive && ch.state === CharacterState.TYPE && !ch.isCat && !ch.isLobster && !ch.isSubagent) {
        // Spawn new snippet randomly
        if (ch.codeSnippets.length < 2 && Math.random() < dt * CODE_SNIPPET_SPAWN_RATE) {
          const snippets = getCodeSnippets(this.locale).filter(text =>
            !/^(stop_reason|tool_calls\[\]|role:|max_tokens=|temperature=|messages\.append\(\)|chat\.completions)$/i.test(text)
          )
          ch.codeSnippets.push({
            text: snippets[Math.floor(Math.random() * snippets.length)] ?? 'working...',
            age: 0,
            x: (Math.random() - 0.5) * 20,
            y: 0,
          })
        }
      }
      this.updateHospitalInteraction(ch, dt)
    }
    // Remove characters that finished despawn
    for (const id of toDelete) {
      this.characters.delete(id)
    }
  }

  getCharacters(): Character[] {
    return Array.from(this.characters.values())
  }

  getBugs(): BugEntity[] {
    return this.bugSystem.getBugs()
  }

  isBugEnabled(): boolean {
    return this.bugSystem.isEnabled()
  }

  setBugEnabled(enabled: boolean): void {
    this.bugSystem.setEnabled(enabled)
  }

  getBugTargetCount(): number {
    return this.bugSystem.getTargetCount()
  }

  setBugTargetCount(count: number): void {
    this.bugSystem.setTargetCount(count, this.bugWorldWidth, this.bugWorldHeight)
  }

  setBugWorldSize(width: number, height: number): void {
    this.bugWorldWidth = Math.max(1, width)
    this.bugWorldHeight = Math.max(1, height)
  }

  setBugCursor(x: number, y: number, active: boolean): void {
    this.bugSystem.setCursor(x, y, active)
  }

  /** Get character at pixel position (for hit testing). Returns id or null. */
  getCharacterAt(worldX: number, worldY: number): number | null {
    const chars = this.getCharacters().sort((a, b) => b.y - a.y)
    for (const ch of chars) {
      // Skip characters that are despawning or pets
      if (ch.matrixEffect === 'despawn') continue
      if (ch.isCat || ch.isLobster) continue
      // Character sprite is 16x24, anchored bottom-center
      // Apply sitting offset to match visual position
      const sittingOffset = ch.state === CharacterState.TYPE ? CHARACTER_SITTING_OFFSET_PX : 0
      const anchorY = ch.y + sittingOffset
      const left = ch.x - CHARACTER_HIT_HALF_WIDTH
      const right = ch.x + CHARACTER_HIT_HALF_WIDTH
      const top = anchorY - CHARACTER_HIT_HEIGHT
      const bottom = anchorY
      if (worldX >= left && worldX <= right && worldY >= top && worldY <= bottom) {
        return ch.id
      }
    }
    return null
  }
}
