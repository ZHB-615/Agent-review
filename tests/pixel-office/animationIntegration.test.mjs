import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const types = fs.readFileSync(new URL('../../lib/pixel-office/types.ts', import.meta.url), 'utf8')
const characters = fs.readFileSync(new URL('../../lib/pixel-office/engine/characters.ts', import.meta.url), 'utf8')
const renderer = fs.readFileSync(new URL('../../lib/pixel-office/engine/renderer.ts', import.meta.url), 'utf8')
const officeState = fs.readFileSync(new URL('../../lib/pixel-office/engine/officeState.ts', import.meta.url), 'utf8')

test('character exposes isolated animation runtime fields', () => {
  assert.match(types, /motion\?:\s*\{/)
  assert.match(types, /animation\?:\s*\{/)
  assert.match(types, /activeInteraction\?:\s*\{/)
})

test('createCharacter initializes animation runtime fields', () => {
  assert.match(characters, /motion:\s*\{/)
  assert.match(characters, /animation:\s*\{/)
  assert.match(characters, /activeInteraction:\s*null/)
})

test('characters delegate movement and animation phase to helper modules', () => {
  assert.match(characters, /advancePointMotion/)
  assert.match(characters, /advanceAnimationPhase/)
  assert.match(characters, /inferAnimationIntent/)
  assert.doesNotMatch(
    characters,
    /const t = Math\.min\(1, step \/ distance\)[\s\S]*?ch\.x \+= dx[\s\S]*?ch\.y \+= dy/,
    'reference-image movement should not keep the old inline interpolation block',
  )
})

test('renderer uses animation helpers for reference walk frames', () => {
  assert.match(renderer, /getDistanceCycleFrame/)
  assert.match(renderer, /getPatternFrame/)
  assert.doesNotMatch(
    renderer,
    /const getCycleFrame = \(frameCount: number\): number => \{[\s\S]*?Math\.floor\(\(walkAnimationPhase % 1\) \* frameCount\)/,
  )
})

test('office state delegates hospital interaction lifecycle', () => {
  assert.match(officeState, /createHospitalInteraction/)
  assert.match(officeState, /advanceInteraction/)
  assert.match(officeState, /activeInteraction/)
})

test('office state clears hospital task overlays when character state changes away from work', () => {
  assert.match(officeState, /const nextInteraction = createHospitalInteraction/)
  assert.match(officeState, /if \(!nextInteraction\) \{\s*ch\.activeInteraction = null/)
  assert.doesNotMatch(officeState, /role === 'writer' && !ch\.isActive && ch\.state === CharacterState\.IDLE/)
  assert.doesNotMatch(officeState, /ch\.activeInteraction = advanceInteraction\(ch\.activeInteraction, dt\)\s+if \(ch\.activeInteraction \|\|/)
})

test('agent sync clears bubble and tool artifacts when runtime state becomes idle or offline', () => {
  const bridge = fs.readFileSync(new URL('../../lib/pixel-office/agentBridge.ts', import.meta.url), 'utf8')
  assert.match(bridge, /case 'idle':[\s\S]*office\.setAgentTool\(charId, null\)/)
  assert.match(bridge, /case 'idle':[\s\S]*office\.setAgentActive\(charId, false\)/)
  assert.match(bridge, /case 'idle':[\s\S]*office\.dismissBubble\(charId\)/)
  assert.match(bridge, /if \(activity\.state === 'offline'\) \{[\s\S]*office\.removeAgent\(charId\)/)
})

test('agent sync normalizes agent ids so case-only duplicates do not spawn two characters', () => {
  const bridge = fs.readFileSync(new URL('../../lib/pixel-office/agentBridge.ts', import.meta.url), 'utf8')
  assert.match(bridge, /normalizeAgentIdentityKey/)
  assert.match(bridge, /const currentAgentIds = new Set\(activities\.map\(a => normalizeAgentIdentityKey\(a\.agentId\)\)\)/)
  assert.match(bridge, /const normalizedAgentId = normalizeAgentIdentityKey\(activity\.agentId\)/)
})

test('renderer renders active interaction overlays through a focused helper', () => {
  assert.match(renderer, /renderInteractionOverlay/)
  assert.match(renderer, /activeInteraction/)
  assert.match(renderer, /case 'case-card'/)
  assert.match(renderer, /case 'device-waveform'/)
})

test('case-card overlay is stable and visibly medical instead of a tiny blinking square', () => {
  assert.match(renderer, /const isPersistent = !Number\.isFinite\(ch\.activeInteraction\.duration\)/)
  assert.match(renderer, /case-card[\s\S]*?fillText\('\+'/)
  assert.match(renderer, /case-card[\s\S]*?moveTo\(ox \+ 5 \* zoom/)
  assert.match(renderer, /case-card[\s\S]*?arc\(ox \+ w \* 0\.78/)
  assert.match(renderer, /case-card[\s\S]*?fillRect\(ox \+ w \* 0\.18/)
  assert.doesNotMatch(renderer, /const w = Math\.max\(12, 8 \* zoom\)/)
})

test('hospital overlays anchor near the upper body instead of the foot point', () => {
  assert.match(renderer, /getInteractionOverlayLayout/)
  assert.match(renderer, /anchor:\s*'upper-right'/)
  assert.match(renderer, /anchor:\s*'tablet'/)
  assert.doesNotMatch(renderer, /const ox = x \+ 6 \* zoom\s+const oy = y - 42 \* zoom/)
})

test('research and builder overlays have visible semantic marks instead of empty boxes', () => {
  assert.match(renderer, /case 'scan-screen'[\s\S]*?arc\(/)
  assert.match(renderer, /case 'scan-screen'[\s\S]*?lineTo\(ox \+ w - 3 \* zoom/)
  assert.match(renderer, /case 'tool-progress'[\s\S]*?moveTo\(ox \+ 4 \* zoom/)
  assert.match(renderer, /case 'checklist'[\s\S]*?fillText\('✓'/)
})
