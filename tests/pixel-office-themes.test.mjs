import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const root = process.cwd()
const themeFile = path.join(root, 'lib/pixel-office/themes/officeThemes.ts')
const pageFile = path.join(root, 'app/pixel-office/page.tsx')
const layoutApiFile = path.join(root, 'app/api/pixel-office/layout/route.ts')

assert.ok(fs.existsSync(themeFile), 'office theme registry file should exist')

const themeSource = fs.readFileSync(themeFile, 'utf8')
assert.match(themeSource, /DEFAULT_OFFICE_THEME_ID\s*=\s*'hospital-office'/, 'default office theme id should be hospital-office for demos')
assert.match(themeSource, /officeThemes/, 'theme registry should export officeThemes')
assert.match(themeSource, /referenceBaseImagePath:\s*'\/assets\/pixel-office\/generated\/sci-fi-base\.webp'/, 'default theme should keep current base image')
assert.match(themeSource, /hotspots:\s*{[\s\S]*bulletin[\s\S]*reception/, 'theme should own reference hotspots')
assert.match(themeSource, /id:\s*'hospital-office'/, 'hospital office theme should be registered')
assert.match(themeSource, /name:\s*'医院办公室'/, 'hospital office theme should use the approved Chinese name')
assert.match(themeSource, /referenceBaseImagePath:\s*'\/assets\/pixel-office\/generated\/hospital-office-v3-4k\.webp'/, 'hospital theme should reference the optimized 4K hospital background asset')
assert.match(themeSource, /id:\s*'hospital-office'[\s\S]*referenceViewportMode:\s*'stretch'/, 'default hospital office theme should use full-image stretch viewport')
assert.match(themeSource, /id:\s*'finance-office'[\s\S]*referenceViewportMode:\s*'stretch'/, 'finance theme should use the same full-image stretch viewport')
assert.match(themeSource, /id:\s*'hospital-office'[\s\S]*referenceViewportMode:\s*'stretch'/, 'hospital theme should render the full final background without source cropping')
assert.match(themeSource, /referenceAgentSpriteBasePath:\s*'\/assets\/pixel-office\/generated\/hospital-agents\/views'/, 'hospital theme should use the hospital agent sprite directory')
assert.match(themeSource, /referenceAgentSpriteNames:[\s\S]*hospital-main[\s\S]*hospital-assistant/, 'hospital theme should load hospital role sprites and the dynamic-agent fallback sprite')
assert.match(themeSource, /agentSpriteProfiles:[\s\S]*main:[\s\S]*hospital-main[\s\S]*coordinator:[\s\S]*hospital-coordinator[\s\S]*gateway_sre:[\s\S]*hospital-sre[\s\S]*frontdesk:[\s\S]*hospital-frontdesk[\s\S]*fallback:[\s\S]*hospital-assistant/, 'hospital theme should map OpenClaw roles and unknown custom agents to hospital sprites')

const pageSource = fs.readFileSync(pageFile, 'utf8')
assert.match(pageSource, /OFFICE_THEME_STORAGE_KEY/, 'page should persist selected office theme locally')
assert.match(pageSource, /officeThemes/, 'page should render from the theme registry')
assert.match(pageSource, /setOfficeThemeId/, 'page should expose a theme switch control')

const layoutApiSource = fs.readFileSync(layoutApiFile, 'utf8')
assert.match(layoutApiSource, /themeId/, 'layout API should accept a theme id')
assert.match(layoutApiSource, /layout-[^'"]*\.json/, 'layout API should save theme-specific layout files')
