import assert from 'node:assert/strict'
import test from 'node:test'

import { hospitalOfficeV2Map } from '../../lib/pixel-office/map/hospitalOfficeV2Map.ts'
import {
  findNearestAgentWalkablePoint,
  isAgentPointWalkable,
  resolveMapPath,
} from '../../lib/pixel-office/map/officeMapRuntime.ts'

test('hospital semantic work docks are legal agent foot points', () => {
  for (const role of ['writer', 'builder', 'tester'] as const) {
    const dock = hospitalOfficeV2Map.roleDocks[role]
    assert.ok(dock, `missing ${role} dock`)
    assert.equal(isAgentPointWalkable(hospitalOfficeV2Map, dock), true, `${role} dock must be a legal foot point`)
  }
})

test('hospital semantic work docks resolve when the agent is already in that department', () => {
  for (const role of ['writer', 'builder', 'tester'] as const) {
    const dock = hospitalOfficeV2Map.roleDocks[role]
    const resolved = resolveMapPath(hospitalOfficeV2Map, dock, role)
    assert.ok(resolved, `${role} should resolve a legal local path at its department dock`)
    assert.equal(resolved.dock.id, hospitalOfficeV2Map.semanticDocks?.[role]?.[0]?.id, `${role} should use its first semantic dock`)
  }
})

test('hospital writer builder and tester are assigned to separate departments', () => {
  const writer = hospitalOfficeV2Map.roleDocks.writer
  const builder = hospitalOfficeV2Map.roleDocks.builder
  const tester = hospitalOfficeV2Map.roleDocks.tester

  assert.equal(writer.waypointId, 'pharmacy-door-inside')
  assert.equal(builder.waypointId, 'imaging-door-inside')
  assert.equal(tester.waypointId, 'imaging-door-inside')
  assert.notEqual(builder.id, tester.id)
  assert.equal(hospitalOfficeV2Map.semanticDocks?.writer?.[0]?.id, 'semantic-writer-pharmacy-records')
  assert.equal(hospitalOfficeV2Map.semanticDocks?.builder?.[0]?.id, 'semantic-builder-imaging-console')
  assert.equal(hospitalOfficeV2Map.semanticDocks?.tester?.[0]?.id, 'semantic-tester-imaging')
})

test('configured hospital docks do not silently depend on nearest-point correction', () => {
  for (const role of ['writer', 'builder', 'tester'] as const) {
    const dock = hospitalOfficeV2Map.roleDocks[role]
    const nearest = findNearestAgentWalkablePoint(hospitalOfficeV2Map, dock, 160)
    assert.ok(nearest, `${role} dock should have a nearby legal point`)
    assert.ok(
      Math.hypot(nearest.x - dock.x, nearest.y - dock.y) <= 1,
      `${role} dock should already be precise; nearest correction was ${JSON.stringify(nearest)}`,
    )
  }
})
