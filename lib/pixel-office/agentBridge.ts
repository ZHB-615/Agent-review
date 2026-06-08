import { OfficeState } from './engine/officeState'
import { resolveAgentVisualProfile } from './agentVisualProfile'
export { resolveAgentVisualProfile } from './agentVisualProfile'

export interface SubagentInfo {
  toolId: string
  label: string
  sessionKey?: string
  childSessionKey?: string
  activityEvents?: Array<{ key: string; text: string; at: number }>
}

export interface AgentActivity {
  agentId: string
  name: string
  emoji: string
  state: 'idle' | 'working' | 'waiting' | 'offline'
  currentTool?: string
  toolStatus?: string
  description?: string
  tools?: string[]
  capabilities?: string[]
  lastActive: number
  subagents?: SubagentInfo[]
}

/** Track which subagent keys were active last sync, per parent agent */
const prevSubagentKeys = new Map<string, Set<string>>()

/** Track previous agent states to detect offline→working transitions */
const prevAgentStates = new Map<string, string>()

function normalizeAgentIdentityKey(agentId: string): string {
  return agentId.trim().toLowerCase()
}

function inferHospitalWorkflowSourceRoom(activity: AgentActivity, sub: SubagentInfo): 'imaging' | 'lab' | 'pharmacy' | 'treatment' {
  const evidence = `${activity.agentId} ${activity.name} ${activity.description ?? ''} ${(activity.tools ?? []).join(' ')} ${(activity.capabilities ?? []).join(' ')} ${sub.toolId} ${sub.label}`.toLowerCase()
  if (/(image|imaging|scan|xray|x-ray|ct|mri|radiology|影像|扫描)/.test(evidence)) return 'imaging'
  if (/(lab|laboratory|sample|blood|sql|data|dataset|检验|实验|样本|数据)/.test(evidence)) return 'lab'
  if (/(pharmacy|drug|medication|medicine|药|用药)/.test(evidence)) return 'pharmacy'
  if (/(treatment|procedure|therapy|plan|处置|治疗)/.test(evidence)) return 'treatment'
  if (/(ops|sre|monitor|infra|deploy|risk|设备|监控|风险)/.test(evidence)) return 'treatment'
  return 'lab'
}

export function syncAgentsToOffice(
  activities: AgentActivity[],
  office: OfficeState,
  agentIdMap: Map<string, number>,
  nextIdRef: { current: number },
): void {
  const currentAgentIds = new Set(activities.map(a => normalizeAgentIdentityKey(a.agentId)))
  const visualProfiles = resolveAgentVisualProfile.forAgentSet(activities)

  // Remove agents that are no longer present
  for (const [agentId, charId] of agentIdMap) {
    if (!currentAgentIds.has(agentId)) {
      office.removeAllSubagents(charId)
      office.removeAgent(charId)
      agentIdMap.delete(agentId)
      prevSubagentKeys.delete(agentId)
    }
  }

  for (let activityIndex = 0; activityIndex < activities.length; activityIndex += 1) {
    const activity = activities[activityIndex]!
    const normalizedAgentId = normalizeAgentIdentityKey(activity.agentId)
    if (activity.state === 'offline') {
      if (agentIdMap.has(normalizedAgentId)) {
        const charId = agentIdMap.get(normalizedAgentId)!
        office.removeAllSubagents(charId)
        office.removeAgent(charId)
        agentIdMap.delete(normalizedAgentId)
        prevSubagentKeys.delete(normalizedAgentId)
      }
      prevAgentStates.set(normalizedAgentId, 'offline')
      continue
    }

    let charId = agentIdMap.get(normalizedAgentId)
    if (charId !== undefined && !office.characters.has(charId)) {
      agentIdMap.delete(normalizedAgentId)
      charId = undefined
    }
    if (charId === undefined) {
      charId = nextIdRef.current++
      agentIdMap.set(normalizedAgentId, charId)
      office.addAgent(charId, undefined, undefined, undefined, undefined, false)
      office.spawnAgentAtMeetingSeat(charId)
    }

    // Set label, avoiding duplicated values like "main (main)"
    const ch = office.characters.get(charId)
    if (ch) {
      const displayName = activity.name?.trim()
      ch.label = displayName && displayName !== normalizedAgentId
        ? `${displayName} (${normalizedAgentId})`
        : normalizedAgentId
      const profile = visualProfiles[activityIndex] ?? resolveAgentVisualProfile(activity)
      ch.agentProfileId = profile.spriteId
      ch.preferredRoomId = profile.roomId
      ch.agentRoleKey = profile.roleKey
      ch.agentCanonicalId = profile.canonicalId
      ch.agentVisualProfileReason = profile.reason
      if (profile.roleKey === 'main') {
        office.setHospitalWorkflowTargetActive('main', activity.state === 'working' || activity.state === 'waiting')
      }
    }

    switch (activity.state) {
      case 'working':
        office.setAgentActive(charId, true)
        office.setAgentTool(charId, activity.currentTool || 'working')
        break
      case 'idle':
        office.dismissBubble(charId)
        office.setAgentTool(charId, null)
        office.setAgentActive(charId, false)
        break
      case 'waiting':
        office.setAgentActive(charId, true)
        office.setAgentTool(charId, activity.currentTool || 'working')
        office.showWaitingBubble(charId)
        break
    }

    // Sync subagents
    const currentSubKeys = new Set<string>()
    if (activity.subagents) {
      for (const sub of activity.subagents) {
        const subKey = sub.sessionKey ? `${sub.sessionKey}::${sub.toolId}` : sub.toolId
        currentSubKeys.add(subKey)
        const existingSubId = office.getSubagentId(charId, subKey)
        if (existingSubId === null) {
          const subId = office.addSubagent(charId, subKey)
          office.setAgentActive(subId, true)
          const subCh = office.characters.get(subId)
          if (subCh) subCh.label = office.getTempWorkerLabel()
        } else {
          const subCh = office.characters.get(existingSubId)
          if (subCh) {
            subCh.label = office.getTempWorkerLabel()
            office.setAgentActive(existingSubId, true)
          }
        }
        if (sub.activityEvents?.length) {
          const sourceRoomKey = inferHospitalWorkflowSourceRoom(activity, sub)
          for (const event of sub.activityEvents) {
            office.enqueueHospitalWorkflowEvent({
              key: `${activity.agentId}:${subKey}:${event.key}`,
              text: event.text,
              sourceRoomKey,
              targetRoleKey: 'main',
              targetRoomKey: 'main-diagnosis',
            })
          }
        }
      }
    }

    // Remove subagents that are no longer active
    const prevKeys = prevSubagentKeys.get(normalizedAgentId)
    if (prevKeys) {
      for (const subKey of prevKeys) {
        if (!currentSubKeys.has(subKey)) {
          office.removeSubagent(charId, subKey)
        }
      }
    }
    prevSubagentKeys.set(normalizedAgentId, currentSubKeys)
    prevAgentStates.set(normalizedAgentId, activity.state)
  }
}
