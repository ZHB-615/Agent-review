import assert from 'node:assert/strict'
import test from 'node:test'

import {
  advanceAnimationPhase,
  getDistanceCycleFrame,
  inferAnimationIntent,
} from '../../lib/pixel-office/engine/animation.ts'
import { CharacterState } from '../../lib/pixel-office/types.ts'

test('infers walk intent from walking state', () => {
  assert.equal(inferAnimationIntent({ state: CharacterState.WALK, currentTool: null, systemStatus: 'healthy' }), 'walk')
})

test('infers reading intent from read-like tools', () => {
  assert.equal(inferAnimationIntent({ state: CharacterState.TYPE, currentTool: 'Read', systemStatus: 'healthy' }), 'reading')
  assert.equal(inferAnimationIntent({ state: CharacterState.TYPE, currentTool: 'WebSearch', systemStatus: 'healthy' }), 'reading')
})

test('infers alert intent for down gateway SRE', () => {
  assert.equal(inferAnimationIntent({ state: CharacterState.IDLE, currentTool: null, systemStatus: 'down' }), 'alert')
})

test('advances distance-based phase without depending on dt', () => {
  assert.equal(advanceAnimationPhase(0, 11, 44), 0.25)
  assert.equal(advanceAnimationPhase(0.9, 11, 44), 0.15)
})

test('resolves distance cycle frame for arbitrary frame counts', () => {
  assert.equal(getDistanceCycleFrame(0, 4), 0)
  assert.equal(getDistanceCycleFrame(0.24, 4), 0)
  assert.equal(getDistanceCycleFrame(0.25, 4), 1)
  assert.equal(getDistanceCycleFrame(0.99, 4), 3)
  assert.equal(getDistanceCycleFrame(0.99, 8), 7)
})
