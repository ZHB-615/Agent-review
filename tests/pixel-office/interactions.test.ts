import assert from 'node:assert/strict'
import test from 'node:test'

import {
  advanceInteraction,
  createHospitalInteraction,
} from '../../lib/pixel-office/engine/interactions.ts'

test('maps hospital roles to expected interaction kinds', () => {
  assert.equal(createHospitalInteraction({ role: 'frontdesk', state: 'waiting', tool: null, systemStatus: 'healthy' })?.kind, 'case-card')
  assert.equal(createHospitalInteraction({ role: 'tester', state: 'working', tool: 'Bash', systemStatus: 'healthy' })?.kind, 'checklist')
  assert.equal(createHospitalInteraction({ role: 'writer', state: 'working', tool: 'Write', systemStatus: 'healthy' })?.kind, 'report-folder')
  assert.equal(createHospitalInteraction({ role: 'gateway_sre', state: 'working', tool: null, systemStatus: 'down' })?.kind, 'device-waveform')
})

test('uses long-lived case cards so hospital task cues do not blink continuously', () => {
  const interaction = createHospitalInteraction({ role: 'main', state: 'working', tool: 'Edit', systemStatus: 'healthy' })
  assert.equal(interaction?.kind, 'case-card')
  assert.equal(interaction?.duration, Number.POSITIVE_INFINITY)
  assert.deepEqual(advanceInteraction(interaction, 120), interaction && { ...interaction, age: 120 })
})

test('does not keep role task overlays when the role is no longer working', () => {
  assert.equal(createHospitalInteraction({ role: 'main', state: 'idle', tool: null, systemStatus: 'healthy' }), null)
  assert.equal(createHospitalInteraction({ role: 'main', state: 'waiting', tool: null, systemStatus: 'healthy' }), null)
  assert.equal(createHospitalInteraction({ role: 'researcher', state: 'idle', tool: null, systemStatus: 'healthy' }), null)
  assert.equal(createHospitalInteraction({ role: 'builder', state: 'idle', tool: null, systemStatus: 'healthy' }), null)
  assert.equal(createHospitalInteraction({ role: 'coordinator', state: 'idle', tool: null, systemStatus: 'healthy' }), null)
  assert.equal(createHospitalInteraction({ role: 'tester', state: 'idle', tool: null, systemStatus: 'healthy' }), null)
  assert.equal(createHospitalInteraction({ role: 'writer', state: 'idle', tool: null, systemStatus: 'healthy' }), null)
  assert.equal(createHospitalInteraction({ role: 'writer', state: 'completed', tool: null, systemStatus: 'healthy' }), null)
})

test('returns null for unsupported non-hospital-like role state', () => {
  assert.equal(createHospitalInteraction({ role: 'unknown', state: 'idle', tool: null, systemStatus: 'healthy' }), null)
})

test('advances and expires finite interactions', () => {
  const current = { id: 'tester-checklist', kind: 'checklist' as const, age: 0.8, duration: 1 }
  assert.deepEqual(advanceInteraction(current, 0.1), { id: 'tester-checklist', kind: 'checklist', age: 0.9, duration: 1 })
  assert.equal(advanceInteraction(current, 0.3), null)
})
