import { NextResponse } from 'next/server'
import fs from 'fs'
import path from 'path'
import { OPENCLAW_PIXEL_OFFICE_DIR } from '@/lib/openclaw-paths'

const LAYOUT_DIR = OPENCLAW_PIXEL_OFFICE_DIR
const LAYOUT_FILE = path.join(LAYOUT_DIR, 'layout.json')
const THEME_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/i

function getLayoutFile(themeId: string | null): string {
  if (!themeId || themeId === 'sci-fi-office') return LAYOUT_FILE
  if (!THEME_ID_PATTERN.test(themeId)) return LAYOUT_FILE
  return path.join(LAYOUT_DIR, `layout-${themeId}.json`)
}

export async function GET(request: Request) {
  try {
    const themeId = new URL(request.url).searchParams.get('themeId')
    const layoutFile = getLayoutFile(themeId)
    if (!fs.existsSync(layoutFile)) {
      return NextResponse.json({ layout: null })
    }
    const data = fs.readFileSync(layoutFile, 'utf-8')
    const layout = JSON.parse(data)
    return NextResponse.json({ layout })
  } catch {
    return NextResponse.json({ layout: null })
  }
}

export async function POST(request: Request) {
  try {
    const { layout, themeId } = await request.json()
    if (!layout || layout.version !== 1 || !Array.isArray(layout.tiles)) {
      return NextResponse.json({ error: 'Invalid layout' }, { status: 400 })
    }
    const layoutFile = getLayoutFile(typeof themeId === 'string' ? themeId : null)

    // Ensure directory exists
    if (!fs.existsSync(LAYOUT_DIR)) {
      fs.mkdirSync(LAYOUT_DIR, { recursive: true })
    }

    // Atomic write: write to .tmp then rename
    const tmpFile = layoutFile + '.tmp'
    fs.writeFileSync(tmpFile, JSON.stringify(layout, null, 2), 'utf-8')
    fs.renameSync(tmpFile, layoutFile)

    return NextResponse.json({ success: true })
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 })
  }
}
