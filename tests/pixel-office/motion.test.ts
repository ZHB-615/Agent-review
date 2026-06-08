import assert from 'node:assert/strict'
import test from 'node:test'

import {
  advancePointMotion,
  buildPointSegments,
  smoothstep,
} from '../../lib/pixel-office/engine/motion.ts'

test('smoothstep clamps and eases endpoints', () => {
  assert.equal(smoothstep(-1), 0)
  assert.equal(smoothstep(0), 0)
  assert.equal(smoothstep(1), 1)
  assert.equal(smoothstep(2), 1)
  assert.equal(smoothstep(0.5), 0.5)
})

test('builds distance-bearing point segments', () => {
  const segments = buildPointSegments([
    { x: 0, y: 0 },
    { x: 3, y: 4 },
    { x: 9, y: 4 },
  ])

  assert.equal(segments.length, 2)
  assert.equal(segments[0].distance, 5)
  assert.equal(segments[1].distance, 6)
})

test('advances by distance and reports moved pixels', () => {
  const result = advancePointMotion({
    x: 0,
    y: 0,
    target: { x: 10, y: 0 },
    speedPxPerSec: 20,
    dt: 0.25,
    easing: 'linear',
  })

  assert.equal(result.x, 5)
  assert.equal(result.y, 0)
  assert.equal(result.arrived, false)
  assert.equal(result.movedPx, 5)
})

test('snaps to target when movement reaches destination', () => {
  const result = advancePointMotion({
    x: 8,
    y: 0,
    target: { x: 10, y: 0 },
    speedPxPerSec: 20,
    dt: 0.25,
    easing: 'linear',
  })

  assert.equal(result.x, 10)
  assert.equal(result.y, 0)
  assert.equal(result.arrived, true)
  assert.equal(result.movedPx, 2)
})
