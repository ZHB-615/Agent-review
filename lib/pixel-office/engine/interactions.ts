export type HospitalRole =
  | 'frontdesk'
  | 'main'
  | 'coordinator'
  | 'researcher'
  | 'builder'
  | 'tester'
  | 'writer'
  | 'gateway_sre'
  | 'unknown'

export type HospitalActivityState = 'idle' | 'waiting' | 'working' | 'completed'

export type InteractionKind =
  | 'case-card'
  | 'task-cards'
  | 'scan-screen'
  | 'tool-progress'
  | 'checklist'
  | 'report-folder'
  | 'device-waveform'

export interface InteractionRuntime {
  id: string
  kind: InteractionKind | string
  age: number
  duration: number
}

export interface CreateHospitalInteractionInput {
  role: HospitalRole | string | null
  state: HospitalActivityState
  tool: string | null
  systemStatus?: 'unknown' | 'healthy' | 'degraded' | 'down'
}

export function createHospitalInteraction(input: CreateHospitalInteractionInput): InteractionRuntime | null {
  const role = input.role ?? 'unknown'
  if (role === 'gateway_sre' && input.systemStatus === 'down') {
    return { id: 'gateway_sre-device-waveform', kind: 'device-waveform', age: 0, duration: Number.POSITIVE_INFINITY }
  }
  if (input.state === 'waiting' && role === 'frontdesk') {
    return { id: 'frontdesk-case-card', kind: 'case-card', age: 0, duration: Number.POSITIVE_INFINITY }
  }
  if (input.state !== 'working') return null
  if (role === 'writer') return { id: 'writer-report-folder', kind: 'report-folder', age: 0, duration: Number.POSITIVE_INFINITY }
  if (role === 'main') return { id: 'main-case-card', kind: 'case-card', age: 0, duration: Number.POSITIVE_INFINITY }
  if (role === 'coordinator') return { id: 'coordinator-task-cards', kind: 'task-cards', age: 0, duration: Number.POSITIVE_INFINITY }
  if (role === 'researcher') return { id: 'researcher-scan-screen', kind: 'scan-screen', age: 0, duration: Number.POSITIVE_INFINITY }
  if (role === 'builder') return { id: 'builder-tool-progress', kind: 'tool-progress', age: 0, duration: Number.POSITIVE_INFINITY }
  if (role === 'tester') return { id: 'tester-checklist', kind: 'checklist', age: 0, duration: Number.POSITIVE_INFINITY }
  return null
}

export function advanceInteraction(current: InteractionRuntime | null | undefined, dt: number): InteractionRuntime | null {
  if (!current) return null
  const age = current.age + Math.max(0, dt)
  if (!Number.isFinite(current.duration)) return { ...current, age }
  if (age >= current.duration) return null
  return { ...current, age }
}
