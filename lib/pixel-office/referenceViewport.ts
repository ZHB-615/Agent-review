export interface ReferenceViewport {
  offsetX: number
  offsetY: number
  width: number
  height: number
  scale: number
  sourceX: number
  sourceY: number
  sourceWidth: number
  sourceHeight: number
  sourceScale: number
  sourceScaleX: number
  sourceScaleY: number
}

const REFERENCE_VIEWPORT_ASPECT = 1.5
const REFERENCE_VIEWPORT_FILL = 0.985
const FINANCE_REFERENCE_AGENT_SCALE = 1.3
const HOSPITAL_REFERENCE_AGENT_SCALE = 0.80

export function getReferenceAgentVisualScale(spriteIdOrThemeId: string | null | undefined): number {
  if (!spriteIdOrThemeId) return 1
  if (spriteIdOrThemeId.startsWith('finance-') || spriteIdOrThemeId === 'finance-office') {
    return FINANCE_REFERENCE_AGENT_SCALE
  }
  if (spriteIdOrThemeId.startsWith('hospital-') || spriteIdOrThemeId === 'hospital-office') {
    return HOSPITAL_REFERENCE_AGENT_SCALE
  }
  return 1
}

export function computeReferenceViewport(
  canvasWidth: number,
  canvasHeight: number,
  imageWidth: number,
  imageHeight: number,
  mode: 'cover' | 'contain' | 'stretch' = 'cover',
): ReferenceViewport {
  const maxWidth = canvasWidth * REFERENCE_VIEWPORT_FILL
  const maxHeight = canvasHeight * REFERENCE_VIEWPORT_FILL
  const targetAspect = mode === 'contain' ? imageWidth / imageHeight : REFERENCE_VIEWPORT_ASPECT
  const frameWidth = Math.min(maxWidth, maxHeight * targetAspect)
  const frameHeight = frameWidth / targetAspect
  const sourceAspect = imageWidth / imageHeight
  let sourceX = 0
  let sourceY = 0
  let sourceWidth = imageWidth
  let sourceHeight = imageHeight

  if (mode === 'cover' && sourceAspect > targetAspect) {
    sourceWidth = imageHeight * targetAspect
    sourceX = (imageWidth - sourceWidth) / 2
  } else if (mode === 'cover' && sourceAspect < targetAspect) {
    sourceHeight = imageWidth / targetAspect
    sourceY = (imageHeight - sourceHeight) / 2
  }

  const width = frameWidth
  const height = frameHeight
  const scale = width / imageWidth
  const sourceScaleX = width / sourceWidth
  const sourceScaleY = height / sourceHeight
  const sourceScale = sourceScaleX
  const offsetX = Math.floor((canvasWidth - width) / 2)
  const offsetY = Math.floor((canvasHeight - height) / 2)
  return { offsetX, offsetY, width, height, scale, sourceX, sourceY, sourceWidth, sourceHeight, sourceScale, sourceScaleX, sourceScaleY }
}
