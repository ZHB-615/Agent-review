export type BaseRenderMode = 'legacy-pixel' | 'chibi-base'

export function getBaseRenderMode(cols: number, rows: number): BaseRenderMode {
  void cols
  void rows
  return 'legacy-pixel'
}

export function shouldUseImportedWallSprites(cols: number, rows: number): boolean {
  return cols < 29 || rows < 21
}
