export type AgentVisualRoleKey =
  | 'main'
  | 'coordinator'
  | 'researcher'
  | 'builder'
  | 'writer'
  | 'tester'
  | 'gateway_sre'
  | 'frontdesk'
  | 'fallback'

export interface AgentVisualProfileActivity {
  agentId: string
  name?: string
  displayName?: string
  description?: string
  tools?: string[]
  capabilities?: string[]
  systemRoleType?: 'gateway_sre' | 'frontdesk'
  preferredRoomId?: string
  preferredRoleKey?: AgentVisualRoleKey
}

export interface AgentVisualProfile {
  profileId: string
  roleKey: AgentVisualRoleKey
  roomKey: string
  roomId: string
  spriteId: string
  canonicalId: string
  sideFacing: 'left' | 'right'
  confidence: 'explicit' | 'system' | 'exact' | 'semantic' | 'fallback'
  reason: string
}

const ROLE_PROFILES: Record<AgentVisualRoleKey, Omit<AgentVisualProfile, 'canonicalId' | 'confidence' | 'reason'>> = {
  main: { profileId: 'main', roleKey: 'main', spriteId: 'agent-main-blue', roomKey: 'research', roomId: 'research', sideFacing: 'left' },
  coordinator: { profileId: 'coordinator', roleKey: 'coordinator', spriteId: 'agent-lounge-blue', roomKey: 'meeting', roomId: 'meeting', sideFacing: 'left' },
  researcher: { profileId: 'researcher', roleKey: 'researcher', spriteId: 'agent-lab-green', roomKey: 'research', roomId: 'research', sideFacing: 'left' },
  builder: { profileId: 'builder', roleKey: 'builder', spriteId: 'agent-build-mech', roomKey: 'build', roomId: 'build', sideFacing: 'left' },
  writer: { profileId: 'writer', roleKey: 'writer', spriteId: 'agent-delivery-blond', roomKey: 'delivery', roomId: 'delivery', sideFacing: 'left' },
  tester: { profileId: 'tester', roleKey: 'tester', spriteId: 'agent-delivery-purple', roomKey: 'test', roomId: 'test', sideFacing: 'left' },
  gateway_sre: { profileId: 'gateway_sre', roleKey: 'gateway_sre', spriteId: 'agent-infra-operator', roomKey: 'test', roomId: 'test', sideFacing: 'left' },
  frontdesk: { profileId: 'frontdesk', roleKey: 'frontdesk', spriteId: 'agent-frontdesk', roomKey: 'meeting', roomId: 'meeting', sideFacing: 'left' },
  fallback: { profileId: 'fallback', roleKey: 'fallback', spriteId: 'agent-lab-green', roomKey: 'research', roomId: 'research', sideFacing: 'left' },
}

const EXACT_ROLE_ALIASES: Record<string, AgentVisualRoleKey> = {
  main: 'main',
  coordinator: 'coordinator',
  researcher: 'researcher',
  research: 'researcher',
  datable: 'researcher',
  datatable: 'researcher',
  builder: 'builder',
  build: 'builder',
  writer: 'writer',
  write: 'writer',
  tester: 'tester',
  test: 'tester',
  gateway_sre: 'gateway_sre',
  sre: 'gateway_sre',
  frontdesk: 'frontdesk',
  fallback: 'fallback',
}

const SEMANTIC_ROLE_PATTERNS: Array<{ roleKey: AgentVisualRoleKey; pattern: RegExp; reason: string }> = [
  { roleKey: 'researcher', pattern: /\b(data|db|sql|table|etl|analytics?|dataset|datable|datatable|research|search|retrieval|rag|analysis|analy[sz]e)\b/i, reason: 'data/research semantic match' },
  { roleKey: 'builder', pattern: /\b(build|builder|coder|code|dev|developer|engineer|implement|implementation)\b/i, reason: 'code/build semantic match' },
  { roleKey: 'tester', pattern: /\b(test|tester|qa|verify|verification|review|check|checker|lint|risk)\b/i, reason: 'test/qa semantic match' },
  { roleKey: 'gateway_sre', pattern: /\b(ops|sre|deploy|deployment|infra|monitor|gateway|server|provider|model|token)\b/i, reason: 'ops/sre semantic match' },
  { roleKey: 'writer', pattern: /\b(write|writer|doc|docs|document|report|content|summary|summarize|final)\b/i, reason: 'write/docs semantic match' },
  { roleKey: 'coordinator', pattern: /\b(coordinator|coordinate|planner|plan|lead|manager|orchestrator)\b/i, reason: 'coordination semantic match' },
  { roleKey: 'main', pattern: /\b(main|primary|principal)\b/i, reason: 'main semantic match' },
]

const UNKNOWN_ROLE_POOL: AgentVisualRoleKey[] = [
  'researcher',
  'builder',
  'writer',
  'tester',
  'coordinator',
  'gateway_sre',
]

const UNKNOWN_ROOM_POOL = [
  'research',
  'build',
  'delivery',
  'test',
  'meeting',
  'infra',
] as const

export const LEGACY_AGENT_PROFILE_ROLE_KEYS: Record<string, AgentVisualRoleKey> = {
  'agent-main-blue': 'main',
  'agent-lounge-blue': 'coordinator',
  'agent-lab-green': 'researcher',
  'agent-build-mech': 'builder',
  'agent-delivery-blond': 'writer',
  'agent-delivery-purple': 'tester',
  'agent-infra-operator': 'gateway_sre',
  'agent-frontdesk': 'frontdesk',
  fallback: 'fallback',
}

function stableHash(input: string): number {
  let hash = 2166136261
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function normalizeToken(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/^[^:]+:/, '')
    .replace(/[\s-]+/g, '_')
    .replace(/[^a-z0-9_\u4e00-\u9fff]+/g, '_')
    .replace(/^_+|_+$/g, '')
}

export function getCanonicalAgentId(agentId: string): string {
  return normalizeToken(agentId)
}

function functionalEvidenceTextFor(activity: AgentVisualProfileActivity): string {
  return [
    activity.description,
    ...(activity.tools ?? []),
    ...(activity.capabilities ?? []),
  ]
    .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
    .map(value => value.replace(/[_:-]+/g, ' '))
    .join(' ')
}

function withResolution(
  roleKey: AgentVisualRoleKey,
  canonicalId: string,
  confidence: AgentVisualProfile['confidence'],
  reason: string,
  roomOverride?: string,
): AgentVisualProfile {
  const base = ROLE_PROFILES[roleKey] ?? ROLE_PROFILES.fallback
  return {
    ...base,
    roomKey: roomOverride ?? base.roomKey,
    roomId: roomOverride ?? base.roomId,
    canonicalId,
    confidence,
    reason,
  }
}

function resolveKnownRole(activity: AgentVisualProfileActivity): Omit<AgentVisualProfile, 'canonicalId'> & { canonicalId?: string } | null {
  const canonicalId = getCanonicalAgentId(activity.agentId)
  if (activity.preferredRoleKey) {
    return withResolution(activity.preferredRoleKey, canonicalId, 'explicit', 'preferredRoleKey override', activity.preferredRoomId)
  }
  if (activity.systemRoleType === 'gateway_sre') {
    return withResolution('gateway_sre', canonicalId, 'system', 'systemRoleType gateway_sre', activity.preferredRoomId)
  }
  if (activity.systemRoleType === 'frontdesk') {
    return withResolution('frontdesk', canonicalId, 'system', 'systemRoleType frontdesk', activity.preferredRoomId)
  }

  const exactRole = EXACT_ROLE_ALIASES[canonicalId]
  if (exactRole) return withResolution(exactRole, canonicalId, 'exact', `canonical id ${canonicalId}`, activity.preferredRoomId)

  const readableText = functionalEvidenceTextFor(activity)
  for (const entry of SEMANTIC_ROLE_PATTERNS) {
    if (entry.pattern.test(readableText)) {
      return withResolution(entry.roleKey, canonicalId, 'semantic', entry.reason, activity.preferredRoomId)
    }
  }
  return null
}

export function resolveAgentVisualRoleKey(value: string | undefined): AgentVisualRoleKey | null {
  if (!value) return null
  const normalized = normalizeToken(value)
  return EXACT_ROLE_ALIASES[normalized] ?? LEGACY_AGENT_PROFILE_ROLE_KEYS[normalized] ?? null
}

function fallbackRoleFor(canonicalId: string): AgentVisualRoleKey {
  return UNKNOWN_ROLE_POOL[stableHash(canonicalId) % UNKNOWN_ROLE_POOL.length]
}

function unknownProfileFor(
  canonicalId: string,
  sortedIndex: number,
  roomOverride?: string,
): AgentVisualProfile {
  const roleStart = stableHash(canonicalId) % UNKNOWN_ROLE_POOL.length
  const roomStart = stableHash(`${canonicalId}:room`) % UNKNOWN_ROOM_POOL.length
  const roleKey = UNKNOWN_ROLE_POOL[(roleStart + sortedIndex) % UNKNOWN_ROLE_POOL.length]
  const roomId = roomOverride ?? UNKNOWN_ROOM_POOL[(roomStart + sortedIndex) % UNKNOWN_ROOM_POOL.length]
  const base = ROLE_PROFILES[roleKey]
  return {
    ...base,
    profileId: `custom-${sortedIndex + 1}`,
    roleKey,
    roomKey: roomId,
    roomId,
    canonicalId,
    confidence: 'fallback',
    reason: 'stable distributed custom-agent fallback',
  }
}

function resolveAgentVisualProfileSingle(activity: AgentVisualProfileActivity): AgentVisualProfile {
  const canonicalId = getCanonicalAgentId(activity.agentId)
  const known = resolveKnownRole(activity)
  if (known) return { ...known, canonicalId }
  return unknownProfileFor(canonicalId, stableHash(canonicalId) % UNKNOWN_ROLE_POOL.length, activity.preferredRoomId)
}

function resolveAgentVisualProfilesForSet(activities: AgentVisualProfileActivity[]): AgentVisualProfile[] {
  const knownByIndex = activities.map(resolveKnownRole)
  const unknownIndexes = knownByIndex
    .map((profile, index) => ({ profile, index }))
    .filter(item => !item.profile)
    .map(item => item.index)
    .sort((a, b) => getCanonicalAgentId(activities[a]!.agentId).localeCompare(getCanonicalAgentId(activities[b]!.agentId)))

  const fallbackAssignments = new Map<number, AgentVisualProfile>()
  unknownIndexes.forEach((activityIndex, sortedIndex) => {
    const activity = activities[activityIndex]!
    const canonicalId = getCanonicalAgentId(activity.agentId)
    fallbackAssignments.set(activityIndex, unknownProfileFor(canonicalId, sortedIndex, activity.preferredRoomId))
  })

  return activities.map((activity, index) => {
    const canonicalId = getCanonicalAgentId(activity.agentId)
    const known = knownByIndex[index]
    if (known) return { ...known, canonicalId }
    return fallbackAssignments.get(index) ?? unknownProfileFor(canonicalId, stableHash(canonicalId) % UNKNOWN_ROLE_POOL.length, activity.preferredRoomId)
  })
}

export interface AgentVisualProfileResolver {
  (activity: AgentVisualProfileActivity): AgentVisualProfile
  forAgentSet(activities: AgentVisualProfileActivity[]): AgentVisualProfile[]
}

export const resolveAgentVisualProfile: AgentVisualProfileResolver = Object.assign(
  resolveAgentVisualProfileSingle,
  { forAgentSet: resolveAgentVisualProfilesForSet },
)
