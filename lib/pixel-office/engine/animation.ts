import { CharacterState } from '../types'
import type { CharacterState as CharacterStateType } from '../types'

export type AnimationIntent =
  | 'idle'
  | 'walk'
  | 'typing'
  | 'reading'
  | 'working'
  | 'testing'
  | 'alert'
  | 'settle'

const READING_TOOLS = new Set(['Read', 'Grep', 'Glob', 'WebFetch', 'WebSearch'])
const TESTING_TOOLS = new Set(['Bash', 'Test', 'pytest', 'npm test', 'build'])

export interface InferAnimationInput {
  state: CharacterStateType
  currentTool: string | null
  systemStatus?: 'unknown' | 'healthy' | 'degraded' | 'down'
  settleTimer?: number
}

export function inferAnimationIntent(input: InferAnimationInput): AnimationIntent {
  if ((input.settleTimer ?? 0) > 0) return 'settle'
  if (input.systemStatus === 'down') return 'alert'
  if (input.state === CharacterState.WALK) return 'walk'
  if (input.state === CharacterState.IDLE) return 'idle'
  if (input.currentTool && READING_TOOLS.has(input.currentTool)) return 'reading'
  if (input.currentTool && TESTING_TOOLS.has(input.currentTool)) return 'testing'
  if (input.state === CharacterState.TYPE && input.currentTool) return 'working'
  return 'typing'
}

export function advanceAnimationPhase(
  currentPhase: number,
  movedPx: number,
  pixelsPerCycle: number,
): number {
  if (pixelsPerCycle <= 0) return currentPhase % 1
  const phase = ((currentPhase % 1) + movedPx / pixelsPerCycle) % 1
  return Number(phase.toFixed(12))
}

export function getDistanceCycleFrame(phase: number, frameCount: number): number {
  if (frameCount <= 1) return 0
  const normalized = ((phase % 1) + 1) % 1
  return Math.floor(normalized * frameCount) % frameCount
}

export function getPatternFrame(phase: number, pattern: number[], frameCount: number): number {
  if (frameCount <= 1 || pattern.length === 0) return 0
  const normalized = ((phase % 1) + 1) % 1
  const patternIndex = Math.floor(normalized * pattern.length) % pattern.length
  return pattern[patternIndex] % frameCount
}
