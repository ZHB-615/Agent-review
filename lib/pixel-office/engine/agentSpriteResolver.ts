import { LEGACY_AGENT_PROFILE_ROLE_KEYS, resolveAgentVisualRoleKey } from '../agentVisualProfile.ts'

export interface AgentSpriteTheme {
  agentSpriteProfiles?: Record<string, string>
}

export interface AgentSpriteResolutionInput {
  label: string
  agentProfileId?: string
  agentRoleKey?: string
  systemRoleType?: string
  theme?: AgentSpriteTheme
}

function normalizeRoleLabel(label: string): string {
  return label.trim().toLowerCase().replace(/[\s-]+/g, '_')
}

function resolveThemeProfile(themeProfiles: Record<string, string> | undefined, key: string | undefined): string | undefined {
  if (!themeProfiles || !key) return undefined
  return themeProfiles[key]
}

export function resolveThemeAgentSpriteId(input: AgentSpriteResolutionInput): string | undefined {
  const themeProfiles = input.theme?.agentSpriteProfiles
  const label = input.label
  const normalizedLabel = normalizeRoleLabel(label)

  if (input.systemRoleType === 'frontdesk') return resolveThemeProfile(themeProfiles, 'frontdesk') ?? 'agent-frontdesk'
  if (input.systemRoleType === 'gateway_sre') return resolveThemeProfile(themeProfiles, 'gateway_sre') ?? 'agent-infra-operator'

  const roleKey = resolveAgentVisualRoleKey(input.agentRoleKey)
    ?? LEGACY_AGENT_PROFILE_ROLE_KEYS[input.agentRoleKey ?? '']
    ?? resolveAgentVisualRoleKey(input.agentProfileId)
    ?? LEGACY_AGENT_PROFILE_ROLE_KEYS[input.agentProfileId ?? '']
  const roleThemeProfile = resolveThemeProfile(themeProfiles, roleKey)
  if (roleThemeProfile) return roleThemeProfile

  if (normalizedLabel === 'main') return resolveThemeProfile(themeProfiles, 'main') ?? 'agent-main-blue'
  const labelProfile = resolveThemeProfile(themeProfiles, normalizedLabel)
  if (labelProfile) return labelProfile

  const directThemeProfile = resolveThemeProfile(themeProfiles, input.agentProfileId)
  if (directThemeProfile) return directThemeProfile

  return resolveThemeProfile(themeProfiles, 'fallback')
}
