import assert from 'node:assert/strict'
import test from 'node:test'

import { buildRuntimeOfficeActivities } from '../../lib/pixel-office/runtimeActivity.ts'
import { resolveThemeAgentSpriteId } from '../../lib/pixel-office/engine/agentSpriteResolver.ts'
import { resolveAgentVisualProfile } from '../../lib/pixel-office/agentVisualProfile.ts'

test('dedupes runtime office agents by case-insensitive display identity', () => {
  const activities = buildRuntimeOfficeActivities('openclaw', [
    {
      engineId: 'openclaw',
      agentId: 'DataTable',
      displayId: 'openclaw:DataTable',
      name: 'DataTable',
      emoji: '🤖',
      model: 'x',
      session: { lastActive: Date.now(), totalTokens: 0, contextTokens: 0, sessionCount: 1, messageCount: 1, weeklyResponseMs: [], weeklyTokens: [] },
    },
    {
      engineId: 'openclaw',
      agentId: 'datatable',
      displayId: 'openclaw:datatable',
      name: 'datatable',
      emoji: '🤖',
      model: 'x',
      session: { lastActive: Date.now(), totalTokens: 0, contextTokens: 0, sessionCount: 2, messageCount: 5, weeklyResponseMs: [], weeklyTokens: [] },
    },
  ])

  assert.equal(activities.length, 1)
  assert.equal(activities[0]?.agentId, 'openclaw:datatable')
})

test('runtime office activities carry functional evidence from runtime agents', () => {
  const activities = buildRuntimeOfficeActivities('openclaw', [
    {
      engineId: 'openclaw',
      agentId: 'Alpha',
      displayId: 'openclaw:Alpha',
      name: 'Alice',
      emoji: '🤖',
      model: 'x',
      description: 'Handles datasets and SQL analysis',
      tools: ['sql_query'],
      capabilities: ['dataset analysis'],
      session: { lastActive: Date.now(), totalTokens: 0, contextTokens: 0, sessionCount: 1, messageCount: 1, weeklyResponseMs: [], weeklyTokens: [] },
    },
  ])

  assert.deepEqual(activities[0]?.tools, ['sql_query'])
  assert.deepEqual(activities[0]?.capabilities, ['dataset analysis'])
  assert.equal(activities[0]?.description, 'Handles datasets and SQL analysis')
})

test('maps main and datatable to distinct hospital sprites', () => {
  const hospitalTheme = {
    agentSpriteProfiles: {
      main: 'hospital-main',
      coordinator: 'hospital-coordinator',
      researcher: 'hospital-researcher',
      builder: 'hospital-builder',
      writer: 'hospital-writer',
      tester: 'hospital-tester',
      gateway_sre: 'hospital-sre',
      frontdesk: 'hospital-frontdesk',
      fallback: 'hospital-assistant',
    },
  }

  assert.equal(resolveThemeAgentSpriteId({
    label: 'main',
    agentProfileId: 'agent-main-blue',
    theme: hospitalTheme,
  }), 'hospital-main')
  assert.notEqual(resolveThemeAgentSpriteId({
    label: 'DataTable (datatable)',
    agentProfileId: 'agent-lab-green',
    theme: hospitalTheme,
  }), 'hospital-main')
  assert.notEqual(resolveThemeAgentSpriteId({
    label: 'DataTable (datatable)',
    agentProfileId: 'agent-lab-green',
    theme: hospitalTheme,
  }), 'hospital-assistant')
})

test('uses resolved profile before decorated labels when selecting theme sprites', () => {
  const hospitalTheme = {
    agentSpriteProfiles: {
      main: 'hospital-main',
      researcher: 'hospital-researcher',
      fallback: 'hospital-assistant',
    },
  }

  assert.equal(resolveThemeAgentSpriteId({
    label: 'Main (openclaw:datable)',
    agentProfileId: 'agent-lab-green',
    agentRoleKey: 'researcher',
    theme: hospitalTheme,
  }), 'hospital-researcher')
})

test('uses normalized role key before stale sprite ids when selecting hospital sprites', () => {
  const hospitalTheme = {
    agentSpriteProfiles: {
      main: 'hospital-main',
      gateway_sre: 'hospital-sre',
      fallback: 'hospital-assistant',
    },
  }

  assert.equal(resolveThemeAgentSpriteId({
    label: 'main',
    agentProfileId: 'agent-infra-operator',
    agentRoleKey: 'main',
    theme: hospitalTheme,
  }), 'hospital-main')
})

test('does not infer datable as main when display name is decorated as Main', () => {
  const profile = resolveAgentVisualProfile({
    agentId: 'datable',
    name: 'Main',
  })

  assert.equal(profile.spriteId, 'agent-lab-green')
  assert.notEqual(profile.spriteId, 'agent-main-blue')
})

test('normalizes runtime-prefixed agent ids without letting display names override function evidence', () => {
  const profile = resolveAgentVisualProfile({
    agentId: 'openclaw:datable',
    name: 'Main',
    tools: ['sql_query', 'dataset_fetch'],
  })

  assert.equal(profile.canonicalId, 'datable')
  assert.equal(profile.roleKey, 'researcher')
  assert.equal(profile.spriteId, 'agent-lab-green')
  assert.notEqual(profile.spriteId, 'agent-main-blue')
})

test('classifies agent function from tools capabilities and descriptions instead of names', () => {
  assert.equal(resolveAgentVisualProfile({ agentId: 'runtime:alpha', name: 'Main', tools: ['sql_query', 'dataset_fetch'] }).roleKey, 'researcher')
  assert.equal(resolveAgentVisualProfile({ agentId: 'tenant:bravo', name: 'Warehouse', capabilities: ['execute regression tests', 'verify outputs'] }).roleKey, 'tester')
  assert.equal(resolveAgentVisualProfile({ agentId: 'charlie', name: 'Alice', description: 'Deploy services and monitor infrastructure' }).roleKey, 'gateway_sre')
  assert.equal(resolveAgentVisualProfile({ agentId: 'delta', name: 'R1', tools: ['write_report', 'summarize_findings'] }).roleKey, 'writer')
})

test('does not infer business function from arbitrary ids or display names alone', () => {
  const profiles = resolveAgentVisualProfile.forAgentSet([
    { agentId: 'runtime:sql_agent', name: 'Main' },
    { agentId: 'tenant:qa-verify', name: 'Review Checker' },
    { agentId: 'ops-deploy', name: 'Monitor' },
  ])

  assert.ok(profiles.every(profile => profile.confidence === 'fallback'))
  assert.ok(new Set(profiles.map(profile => profile.roomId)).size >= 2)
})

test('keeps same-function agents together when functional evidence matches', () => {
  const profiles = resolveAgentVisualProfile.forAgentSet([
    { agentId: 'tenant:alpha', name: 'Alice', tools: ['sql_query', 'dataset_fetch'] },
    { agentId: 'tenant:bravo', name: 'Bob', capabilities: ['dataset analysis', 'sql warehouse access'] },
    { agentId: 'tenant:charlie', name: 'Carol', tools: ['write_report'] },
  ])

  assert.equal(profiles[0]?.roleKey, 'researcher')
  assert.equal(profiles[1]?.roleKey, 'researcher')
  assert.equal(profiles[0]?.roomId, profiles[1]?.roomId)
  assert.notEqual(profiles[0]?.roomId, profiles[2]?.roomId)
})

test('distributes unknown agents across available profiles for a stable agent set', () => {
  const profiles = resolveAgentVisualProfile.forAgentSet([
    { agentId: 'tenant:alpha' },
    { agentId: 'tenant:bravo' },
    { agentId: 'tenant:charlie' },
    { agentId: 'tenant:delta' },
  ])

  const firstRun = profiles.map(profile => profile.spriteId)
  const secondRun = resolveAgentVisualProfile.forAgentSet([
    { agentId: 'tenant:delta' },
    { agentId: 'tenant:charlie' },
    { agentId: 'tenant:bravo' },
    { agentId: 'tenant:alpha' },
  ]).map(profile => `${profile.canonicalId}:${profile.spriteId}`).sort()

  assert.ok(new Set(firstRun).size >= 3)
  assert.ok(new Set(profiles.map(profile => profile.roomId)).size >= 3)
  assert.ok(profiles.every(profile => profile.profileId.startsWith('custom-')))
  assert.ok(profiles.every(profile => profile.reason.includes('custom-agent fallback')))
  assert.deepEqual(
    profiles.map(profile => `${profile.canonicalId}:${profile.spriteId}`).sort(),
    secondRun,
  )
})
