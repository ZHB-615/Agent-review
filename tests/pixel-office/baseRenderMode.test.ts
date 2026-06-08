import assert from 'node:assert/strict'
import test from 'node:test'

import { getBaseRenderMode, shouldUseImportedWallSprites } from '../../lib/pixel-office/rooms/baseRenderMode.ts'

test('keeps the detailed pixel renderer for base layouts', () => {
  assert.equal(getBaseRenderMode(29, 21), 'legacy-pixel')
  assert.equal(getBaseRenderMode(21, 17), 'legacy-pixel')
})

test('uses custom ship walls for the large base layout', () => {
  assert.equal(shouldUseImportedWallSprites(29, 21), false)
  assert.equal(shouldUseImportedWallSprites(21, 17), true)
})
