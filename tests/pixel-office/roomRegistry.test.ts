import assert from 'node:assert/strict'
import test from 'node:test'

import {
  getRoomIdForTool,
  getRoomOccupancy,
  pickWorkPointForTool,
  ROOM_DEFINITIONS,
} from '../../lib/pixel-office/rooms/roomRegistry.ts'

test('maps agent tools to operating rooms', () => {
  assert.equal(getRoomIdForTool('Read'), 'research')
  assert.equal(getRoomIdForTool('WebSearch'), 'research')
  assert.equal(getRoomIdForTool('apply_patch'), 'build')
  assert.equal(getRoomIdForTool('Bash'), 'test')
  assert.equal(getRoomIdForTool('gateway health'), 'infra')
  assert.equal(getRoomIdForTool(null), 'rest')
})

test('picks a deterministic work point inside the mapped room', () => {
  const firstPick = pickWorkPointForTool('Read', 7)
  const secondPick = pickWorkPointForTool('Read', 7)

  assert.deepEqual(firstPick, secondPick)
  assert.equal(firstPick.roomId, 'research')
  assert.ok(ROOM_DEFINITIONS.research.workPoints.some(point =>
    point.col === firstPick.col && point.row === firstPick.row
  ))
})

test('counts active characters by their current operating room', () => {
  const occupancy = getRoomOccupancy([
    { currentTool: 'Read', isActive: true },
    { currentTool: 'apply_patch', isActive: true },
    { currentTool: 'Bash', isActive: true },
    { currentTool: 'Bash', isActive: false },
    { currentTool: null, isActive: true },
  ])

  assert.equal(occupancy.research, 1)
  assert.equal(occupancy.build, 1)
  assert.equal(occupancy.test, 1)
  assert.equal(occupancy.rest, 1)
})
