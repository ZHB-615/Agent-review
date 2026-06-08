export interface Point {
  x: number
  y: number
}

export interface MotionSegment {
  from: Point
  to: Point
  distance: number
}

export interface AdvancePointMotionInput {
  x: number
  y: number
  target: Point
  speedPxPerSec: number
  dt: number
  easing?: 'linear' | 'smoothstep'
  snapDistancePx?: number
}

export interface AdvancePointMotionResult {
  x: number
  y: number
  arrived: boolean
  movedPx: number
  progress: number
}

export function clamp01(value: number): number {
  if (value <= 0) return 0
  if (value >= 1) return 1
  return value
}

export function smoothstep(value: number): number {
  const t = clamp01(value)
  return t * t * (3 - 2 * t)
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y)
}

export function buildPointSegments(points: Point[]): MotionSegment[] {
  const segments: MotionSegment[] = []
  for (let i = 0; i < points.length - 1; i += 1) {
    const from = points[i]
    const to = points[i + 1]
    segments.push({ from, to, distance: distance(from, to) })
  }
  return segments
}

export function advancePointMotion(input: AdvancePointMotionInput): AdvancePointMotionResult {
  const snapDistancePx = input.snapDistancePx ?? 1.5
  const from = { x: input.x, y: input.y }
  const remaining = distance(from, input.target)
  if (remaining <= snapDistancePx) {
    return {
      x: input.target.x,
      y: input.target.y,
      arrived: true,
      movedPx: remaining,
      progress: 1,
    }
  }

  const step = Math.max(0, input.speedPxPerSec * input.dt)
  const rawProgress = clamp01(step / remaining)
  const progress = input.easing === 'smoothstep' ? smoothstep(rawProgress) : rawProgress
  const nextX = input.x + (input.target.x - input.x) * progress
  const nextY = input.y + (input.target.y - input.y) * progress
  const movedPx = distance(from, { x: nextX, y: nextY })
  const arrived = remaining - movedPx <= snapDistancePx

  if (arrived) {
    return {
      x: input.target.x,
      y: input.target.y,
      arrived: true,
      movedPx: remaining,
      progress: 1,
    }
  }

  return { x: nextX, y: nextY, arrived: false, movedPx, progress }
}
