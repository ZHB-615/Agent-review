'use client'

import { useEffect, useRef, useState, useCallback, useMemo } from 'react'
import { OfficeState, type GatewaySreState } from '@/lib/pixel-office/engine/officeState'
import { renderFrame } from '@/lib/pixel-office/engine/renderer'
import { buildGatewayUrl } from "@/lib/gateway-url"
import type { EditorRenderState } from '@/lib/pixel-office/engine/renderer'
import type { ContributionData } from '@/lib/pixel-office/engine/renderer'
import type { ReferenceAgentSpriteSet } from '@/lib/pixel-office/engine/renderer'
import { resolveAgentVisualProfile, syncAgentsToOffice, AgentActivity } from '@/lib/pixel-office/agentBridge'
import { EditorState } from '@/lib/pixel-office/editor/editorState'
import {
  paintTile, placeFurniture, removeFurniture, moveFurniture,
  rotateFurniture, toggleFurnitureState, canPlaceFurniture,
  expandLayout, getWallPlacementRow,
} from '@/lib/pixel-office/editor/editorActions'
import type { ExpandDirection } from '@/lib/pixel-office/editor/editorActions'
import { TILE_SIZE } from '@/lib/pixel-office/constants'
import { TileType, EditTool, CharacterState } from '@/lib/pixel-office/types'
import type { Character, TileType as TileTypeVal, FloorColor, OfficeLayout } from '@/lib/pixel-office/types'
import { getCatalogEntry, isRotatable } from '@/lib/pixel-office/layout/furnitureCatalog'
import { createDefaultLayout, migrateLayoutColors, serializeLayout } from '@/lib/pixel-office/layout/layoutSerializer'
import {
  playDoneSound,
  playBackgroundMusic,
  stopBackgroundMusic,
  skipToNextTrack,
  unlockAudio,
  setSoundEnabled,
  isSoundEnabled,
} from '@/lib/pixel-office/notificationSound'
import { loadCharacterPNGs, loadWallPNG } from '@/lib/pixel-office/sprites/pngLoader'
import {
  DEFAULT_OFFICE_THEME_ID,
  OFFICE_THEME_STORAGE_KEY,
  getOfficeTheme,
  officeThemes,
} from '@/lib/pixel-office/themes/officeThemes'
import type { OfficeTheme } from '@/lib/pixel-office/themes/officeThemes'
import { getNavigationNodes, type OfficeNavigationGraph } from '@/lib/pixel-office/navigation/officeNavigation'
import { getOccludersForCharacterBounds, isAgentPointWalkable, isPointWalkable } from '@/lib/pixel-office/map/officeMapRuntime'
import type { OfficeMapDefinition } from '@/lib/pixel-office/map/officeMapRuntime'
import { computeReferenceViewport, getReferenceAgentVisualScale } from '@/lib/pixel-office/referenceViewport'
import { useI18n } from '@/lib/i18n'
import { EditorToolbar } from './components/EditorToolbar'
import { EditActionBar } from './components/EditActionBar'
import {
  AgentCard,
  type AgentCardAgent,
  type AgentModelTestResult,
  type AgentSessionTestResult,
  type PlatformTestResult,
} from '../components/agent-card'

function formatTokens(n: number): string {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M'
  if (n >= 1_000) return (n / 1_000).toFixed(1) + 'k'
  return String(n)
}

function formatMs(ms: number): string {
  if (!ms) return '-'
  if (ms < 1000) return ms + 'ms'
  return (ms / 1000).toFixed(1) + 's'
}

type ReleaseInfo = {
  tag: string
  name: string
  publishedAt: string
  body: string
  htmlUrl: string
}

type AgentStats = {
  sessionCount: number
  messageCount: number
  totalTokens: number
  todayAvgResponseMs: number
  weeklyResponseMs: number[]
  weeklyTokens: number[]
  lastActive: number | null
}

type ConfigAgentCard = AgentCardAgent
type PixelOfficeEngineId = 'openclaw' | 'hermes' | 'claude-code'
type HospitalRoleType = 'frontdesk' | 'gateway_sre' | 'researcher' | 'builder' | 'tester' | 'writer' | 'coordinator' | 'main' | 'fallback'
type HospitalChatMessage = { id: string; from: 'agent' | 'user'; text: string }
type HospitalPrompt = { id: string; label: string; userText: string }
type HospitalChatContext = {
  roleType: HospitalRoleType
  agentName: string
  engineLabel: string
  state: string
  model: string
  sessionCount: number | null
  messageCount: number | null
  totalTokens: number | null
  lastActive: number | null
  responseMs: number | null
}

const PIXEL_OFFICE_ENGINE_STORAGE_KEY = 'pixel-office-engine-id'
const HOSPITAL_WORKFLOW_DEMO_STORAGE_KEY = 'pixel-office-hospital-workflow-demo'
  const PIXEL_OFFICE_GENERATED_ASSET_VERSION = '2026-06-03-hospital-role-sprites'

function withPixelOfficeAssetVersion(src: string): string {
  if (!src.startsWith('/assets/pixel-office/generated/')) return src
  const separator = src.includes('?') ? '&' : '?'
  return `${src}${separator}v=${encodeURIComponent(PIXEL_OFFICE_GENERATED_ASSET_VERSION)}`
}

function normalizePixelOfficeEngine(value: unknown): PixelOfficeEngineId {
  if (value === 'claude-code') return 'claude-code'
  return value === 'hermes' ? 'hermes' : 'openclaw'
}

function engineQuery(engine: PixelOfficeEngineId): string {
  return `engine=${encodeURIComponent(engine)}`
}

function getPixelOfficeEngineLabel(engine: PixelOfficeEngineId): string {
  if (engine === 'claude-code') return 'Claude Code'
  return engine === 'hermes' ? 'Hermes' : 'OpenClaw'
}

function formatRuntimeValue(value: number | null | undefined, formatter: (value: number) => string = String): string {
  return typeof value === 'number' && Number.isFinite(value) ? formatter(value) : 'No session data'
}

function formatHospitalLastActive(lastActive: number | null | undefined): string {
  if (!lastActive) return 'No recent activity'
  const deltaMs = Date.now() - lastActive
  if (deltaMs < 60_000) return 'just now'
  if (deltaMs < 3_600_000) return `${Math.max(1, Math.round(deltaMs / 60_000))}m ago`
  if (deltaMs < 86_400_000) return `${Math.max(1, Math.round(deltaMs / 3_600_000))}h ago`
  return new Date(lastActive).toLocaleString()
}

function normalizeRuntimeState(state: string): string {
  if (state === 'working') return 'working'
  if (state === 'waiting') return 'waiting'
  if (state === 'idle') return 'idle'
  if (state === 'offline') return 'offline'
  return state || 'unknown'
}

function getHospitalRoleType(runtimeAgent: AgentActivity | undefined, configAgent: ConfigAgentCard | undefined, character: Character | undefined): HospitalRoleType {
  if (character?.systemRoleType === 'frontdesk') return 'frontdesk'
  if (character?.systemRoleType === 'gateway_sre') return 'gateway_sre'
  const text = `${runtimeAgent?.agentId || ''} ${runtimeAgent?.name || ''} ${configAgent?.id || ''} ${configAgent?.name || ''}`.toLowerCase()
  if (text.includes('frontdesk') || text.includes('reception')) return 'frontdesk'
  if (text.includes('gateway') || text.includes('sre')) return 'gateway_sre'
  if (text.includes('research')) return 'researcher'
  if (text.includes('builder') || text.includes('build')) return 'builder'
  if (text.includes('tester') || text.includes('test')) return 'tester'
  if (text.includes('writer') || text.includes('write')) return 'writer'
  if (text.includes('coordinator')) return 'coordinator'
  if (text.includes('main')) return 'main'
  return 'fallback'
}

function getHospitalRoleLabel(roleType: HospitalRoleType): string {
  const labels: Record<HospitalRoleType, string> = {
    frontdesk: 'Reception Agent',
    gateway_sre: 'Gateway SRE',
    researcher: 'Research Agent',
    builder: 'Builder Agent',
    tester: 'Testing Agent',
    writer: 'Writer Agent',
    coordinator: 'Coordinator Agent',
    main: 'Lead Agent',
    fallback: 'Clinical Runtime Agent',
  }
  return labels[roleType]
}

function buildHospitalPresetPrompts(roleType: HospitalRoleType): HospitalPrompt[] {
  const common: HospitalPrompt[] = [
    { id: 'status', label: '当前状态？', userText: '请汇报你现在的运行状态。' },
    { id: 'sessions', label: '会话情况？', userText: '最近会话和消息情况怎么样？' },
    { id: 'risk', label: '有没有异常？', userText: '当前有没有需要注意的异常？' },
  ]
  const rolePrompts: Partial<Record<HospitalRoleType, HospitalPrompt[]>> = {
    frontdesk: [
      { id: 'triage', label: '接待队列？', userText: '接待台现在的队列情况如何？' },
      { id: 'handoff', label: '交接建议？', userText: '下一步应该交接给哪个 agent？' },
    ],
    gateway_sre: [
      { id: 'gateway', label: 'Gateway 健康？', userText: 'Gateway 和连接状态正常吗？' },
      { id: 'latency', label: '响应耗时？', userText: '最近响应耗时是否稳定？' },
    ],
    researcher: [
      { id: 'research', label: '研究进度？', userText: '研究和知识检索进度如何？' },
      { id: 'summary', label: '摘要一下', userText: '请用一句话总结当前发现。' },
    ],
    builder: [
      { id: 'build', label: '构建进度？', userText: '构建任务推进到哪里了？' },
      { id: 'workspace', label: '工作区状态？', userText: '工作区有没有需要处理的内容？' },
    ],
    tester: [
      { id: 'tests', label: '测试结果？', userText: '测试结果和风险点是什么？' },
      { id: 'failures', label: '失败项？', userText: '有没有失败项需要升级？' },
    ],
    writer: [
      { id: 'report', label: '报告进度？', userText: '报告和文档输出进度如何？' },
      { id: 'nextCopy', label: '下一段写什么？', userText: '下一段应该补充什么内容？' },
    ],
    coordinator: [
      { id: 'dispatch', label: '任务分配？', userText: '当前任务应该如何分配？' },
      { id: 'overview', label: '总览一下', userText: '请给我一个运行总览。' },
    ],
    main: [
      { id: 'overview', label: '总览一下', userText: '请给我一个运行总览。' },
      { id: 'priority', label: '优先级？', userText: '现在最高优先级是什么？' },
    ],
    fallback: [
      { id: 'overview', label: '总览一下', userText: '请给我一个运行总览。' },
      { id: 'nextStep', label: '下一步？', userText: '下一步建议做什么？' },
    ],
  }
  return [...common, ...(rolePrompts[roleType] ?? rolePrompts.fallback ?? [])].slice(0, 5)
}

function buildHospitalWelcomeMessage(context: HospitalChatContext): HospitalChatMessage {
  return {
    id: `welcome:${context.agentName}:${Date.now()}`,
    from: 'agent',
    text: `这里是 ${context.agentName}，${getHospitalRoleLabel(context.roleType)} 已接入 ${context.engineLabel}。当前状态 ${context.state}，可以询问我运行、会话或异常情况。`,
  }
}

function buildHospitalFakeReply(promptId: string, context: HospitalChatContext): string {
  const sessions = formatRuntimeValue(context.sessionCount)
  const messages = formatRuntimeValue(context.messageCount)
  const tokens = formatRuntimeValue(context.totalTokens, formatTokens)
  const response = formatRuntimeValue(context.responseMs, formatMs)
  const lastActive = formatHospitalLastActive(context.lastActive)
  const model = context.model || 'Not configured'
  const base = `${context.agentName} / ${context.engineLabel}`

  if (promptId === 'status') return `${base} 当前为 ${context.state}。模型 ${model}，最近活跃 ${lastActive}。我会继续观察会话信号和任务流转。`
  if (promptId === 'sessions') return `会话侧读数：${sessions} sessions，${messages} messages，累计 ${tokens} tokens。没有数据时表示当前 engine 未暴露对应 session 统计。`
  if (promptId === 'risk') return context.state === 'offline'
    ? `需要注意：${context.agentName} 当前离线。建议先检查 engine home、会话目录和健康诊断。`
    : `目前没有升级为 critical 的异常。平均响应 ${response}，如果持续升高，建议去诊断页查看日志。`
  if (promptId === 'triage') return `接待队列已按 agent 状态分流：working 优先观察，waiting 进入复核，offline 建议交给诊断页处理。`
  if (promptId === 'handoff') return `建议交接给 coordinator 或 main agent，由它们根据 ${context.engineLabel} 的会话热度安排下一步。`
  if (promptId === 'gateway') return `Gateway 侧建议查看服务器状态卡。当前我能看到的 agent 信号是 ${context.state}，响应读数 ${response}。`
  if (promptId === 'latency') return `最近响应耗时显示为 ${response}。如果连续偏高，我会把它标记成需要 SRE 复核的观察项。`
  if (promptId === 'research') return `研究流当前聚焦在会话摘要和知识线索整理。可用统计为 ${sessions} 个会话、${messages} 条消息。`
  if (promptId === 'summary') return `一句话总结：${context.agentName} 正在把 ${context.engineLabel} 的运行信号整理成可观察的医院办公室状态。`
  if (promptId === 'build') return `构建侧优先确认工作区、工具调用和任务状态。当前模型 ${model}，agent 状态 ${context.state}。`
  if (promptId === 'workspace') return `工作区建议从 Workspace 页面复核；我这里展示 runtime 信号，不会修改任何 engine 文件。`
  if (promptId === 'tests') return `测试侧关注失败率、响应耗时和模型可用性。当前响应读数 ${response}，会话样本 ${sessions}。`
  if (promptId === 'failures') return `没有直接读取到失败项时，我会建议先看诊断、日志和模型测试结果，避免把缺数据误判为通过。`
  if (promptId === 'report') return `报告侧可写入运行摘要：${context.engineLabel} / ${context.agentName} / ${context.state} / ${tokens} tokens。`
  if (promptId === 'nextCopy') return `下一段建议描述最近活跃、会话量、模型配置，以及是否有 unsupported capability。`
  if (promptId === 'dispatch') return `调度建议：main 处理总览，researcher 看线索，builder 推进实现，tester 做验证，writer 汇总报告。`
  if (promptId === 'priority') return `最高优先级是保持 ${context.engineLabel} 的会话、模型和日志可观测；缺数据时明确降级展示。`
  if (promptId === 'overview') return `${context.engineLabel} 总览：${context.agentName} 状态 ${context.state}，会话 ${sessions}，消息 ${messages}，最近活跃 ${lastActive}。`
  if (promptId === 'nextStep') return `下一步建议打开对应的会话、统计或日志页面，确认这个 agent 的 runtime 信号是否持续稳定。`
  return `${base} 已收到。当前可见运行状态是 ${context.state}，最近活跃 ${lastActive}。`
}

declare global {
  interface Window {
    __pixelOfficeDebug?: {
      themeId: string
      office: OfficeState
      agents: AgentActivity[]
      characters: Array<{
        id: number
        kind: 'core-agent' | 'system-role' | 'subagent' | 'pet'
        label: string
        x: number
        y: number
        state: string
        dir?: number
        currentTool?: string | null
        isActive?: boolean
        coordinateSpace?: string
        visualMode?: string
        mapPathLength?: number
        navigationPathLength?: number
        nextMapPoint?: { x: number; y: number } | null
        currentPath?: Array<{ x: number; y: number }>
        footPoint?: { x: number; y: number }
        isWalkable?: boolean | null
        isAgentWalkable?: boolean | null
        occluderIds?: string[]
        profile?: string
        systemRole?: string
      }>
    }
  }
}

function getDebugCharacterKind(ch: Character): 'core-agent' | 'system-role' | 'subagent' | 'pet' {
  if (ch.isCat || ch.isLobster) return 'pet'
  if (ch.isSubagent) return 'subagent'
  if (ch.isSystemRole) return 'system-role'
  return 'core-agent'
}

function updatePixelOfficeDebugState(
  office: OfficeState,
  officeThemeId: string,
  agents: AgentActivity[],
): void {
  if (process.env.NODE_ENV === 'production') return
  const mapDefinition = office.getTheme().mapDefinition
  window.__pixelOfficeDebug = {
    themeId: officeThemeId,
    office,
    agents,
    characters: office.getCharacters().map((ch) => ({
      id: ch.id,
      kind: getDebugCharacterKind(ch),
      label: ch.label,
      x: Math.round(ch.x),
      y: Math.round(ch.y),
      state: ch.state,
      dir: ch.dir,
      currentTool: ch.currentTool,
      isActive: ch.isActive,
      coordinateSpace: ch.coordinateSpace,
      visualMode: ch.visualMode,
      mapPathLength: ch.mapPath?.length ?? 0,
      navigationPathLength: ch.navigationPath?.length ?? 0,
      nextMapPoint: ch.mapPath?.[0]
        ? { x: Math.round(ch.mapPath[0].x), y: Math.round(ch.mapPath[0].y) }
        : ch.navigationPath?.[0]
          ? { x: Math.round(ch.navigationPath[0].x), y: Math.round(ch.navigationPath[0].y) }
          : null,
      currentPath: (ch.mapPath ?? ch.navigationPath)?.map((point) => ({
        x: Math.round(point.x),
        y: Math.round(point.y),
      })),
      footPoint: { x: Math.round(ch.x), y: Math.round(ch.y) },
      isWalkable: ch.coordinateSpace === 'reference-image' && mapDefinition
        ? isPointWalkable(mapDefinition, { x: ch.x, y: ch.y })
        : null,
      isAgentWalkable: ch.coordinateSpace === 'reference-image' && mapDefinition
        ? isAgentPointWalkable(mapDefinition, { x: ch.x, y: ch.y })
        : null,
      occluderIds: ch.coordinateSpace === 'reference-image' && mapDefinition
        ? getOccludersForCharacterBounds(mapDefinition, { x: ch.x, y: ch.y }, {
          minX: ch.x - 42,
          maxX: ch.x + 42,
          minY: ch.y - 112,
          maxY: ch.y,
        }).map((occluder) => occluder.id)
        : [],
      profile: ch.agentProfileId,
      canonicalId: ch.agentCanonicalId,
      roleKey: ch.agentRoleKey,
      profileReason: ch.agentVisualProfileReason,
      systemRole: ch.systemRoleType,
    })),
  }
}

function MiniSparkline({ data, width = 120, height = 24, color: fixedColor }: { data: number[]; width?: number; height?: number; color?: string }) {
  const hasData = data.some(v => v > 0)
  if (!hasData) return null
  const validValues = data.filter(v => v > 0)
  let trending: 'up' | 'down' | 'flat' = 'flat'
  if (validValues.length >= 2) {
    const last = validValues[validValues.length - 1]
    const prev = validValues[validValues.length - 2]
    trending = last > prev ? 'up' : last < prev ? 'down' : 'flat'
  }
  const color = fixedColor || (trending === 'up' ? '#f87171' : trending === 'down' ? '#4ade80' : '#f59e0b')
  const max = Math.max(...data)
  const min = Math.min(...data.filter(v => v > 0), max)
  const range = max - min || 1
  const pad = 2
  const pts = data.map((v, i) => {
    const x = pad + (i / (data.length - 1)) * (width - pad * 2)
    const y = v === 0 ? height - pad : (height - pad) - ((v - min) / range) * (height - pad * 2 - 2)
    return { x, y, v }
  })
  const line = pts.map(p => `${p.x},${p.y}`).join(' ')
  const area = `${pts[0].x},${height} ${line} ${pts[pts.length - 1].x},${height}`
  const id = `spark-${Math.random().toString(36).slice(2, 8)}`
  return (
    <svg width={width} height={height} className="inline-block align-middle">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity={0.3} />
          <stop offset="100%" stopColor={color} stopOpacity={0.02} />
        </linearGradient>
      </defs>
      <polygon points={area} fill={`url(#${id})`} />
      <polyline points={line} fill="none" stroke={color} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
      {pts.filter(p => p.v > 0).map((p, i) => (
        <circle key={i} cx={p.x} cy={p.y} r={2} fill={color} opacity={0.9} />
      ))}
    </svg>
  )
}

/** Convert mouse event to tile coordinates */
function mouseToTile(
  clientX: number, clientY: number, canvas: HTMLCanvasElement, office: OfficeState, zoom: number, pan: { x: number; y: number }
): { col: number; row: number; worldX: number; worldY: number } {
  const rect = canvas.getBoundingClientRect()
  const x = clientX - rect.left
  const y = clientY - rect.top
  const cols = office.layout.cols
  const rows = office.layout.rows
  const mapW = cols * TILE_SIZE * zoom
  const mapH = rows * TILE_SIZE * zoom
  const offsetX = (rect.width - mapW) / 2 + pan.x
  const offsetY = (rect.height - mapH) / 2 + pan.y
  const worldX = (x - offsetX) / zoom
  const worldY = (y - offsetY) / zoom
  const col = Math.floor(worldX / TILE_SIZE)
  const row = Math.floor(worldY / TILE_SIZE)
  return { col, row, worldX, worldY }
}

function mouseToReferenceBasePixel(
  clientX: number,
  clientY: number,
  canvas: HTMLCanvasElement,
  image: HTMLImageElement | null,
  theme: OfficeTheme,
): { x: number; y: number } | null {
  if (!image) return null
  const rect = canvas.getBoundingClientRect()
  const viewport = computeReferenceViewport(rect.width, rect.height, image.naturalWidth, image.naturalHeight, theme.referenceViewportMode)
  const { offsetX, offsetY, width: drawW, height: drawH, sourceX, sourceY, sourceScaleX, sourceScaleY } = viewport
  const localX = clientX - rect.left - offsetX
  const localY = clientY - rect.top - offsetY
  if (localX < 0 || localY < 0 || localX > drawW || localY > drawH) return null
  return { x: sourceX + localX / sourceScaleX, y: sourceY + localY / sourceScaleY }
}

function isInRect(point: { x: number; y: number } | null, rect: { x: number; y: number; w: number; h: number }): boolean {
  if (!point) return false
  return point.x >= rect.x && point.x <= rect.x + rect.w && point.y >= rect.y && point.y <= rect.y + rect.h
}

function getReferenceAgentAt(
  point: { x: number; y: number } | null,
  office: OfficeState,
  referencePixelWidth: number,
  themeId?: string,
): number | null {
  if (!point) return null
  const cols = office.layout.cols
  const refZoom = referencePixelWidth / (cols * TILE_SIZE)
  const chars = office.getCharacters()
    .filter(ch => !ch.isCat && !ch.isLobster && ch.matrixEffect !== 'despawn')
    .sort((a, b) => b.y - a.y)
  for (const ch of chars) {
    const visualX = ch.x + (ch.visualOffsetX ?? 0)
    const visualY = ch.y + (ch.visualOffsetY ?? 0)
    const anchorX = ch.coordinateSpace === 'reference-image' ? visualX : visualX * refZoom
    const anchorY = ch.coordinateSpace === 'reference-image' ? visualY : visualY * refZoom
    const seated = ch.state === CharacterState.TYPE && (ch.visualMode === 'seated' || ch.visualMode === 'desk')
    const roleScale = ch.coordinateSpace === 'reference-image' ? getReferenceAgentVisualScale(themeId) : 1
    const height = Math.max(88, refZoom * 2.05) * roleScale * (seated ? 0.94 : 1)
    const width = height * 0.48
    const left = anchorX - width * 0.45
    const right = anchorX + width * 0.45
    const top = anchorY - height
    const bottom = anchorY + height * 0.08
    if (point.x >= left && point.x <= right && point.y >= top && point.y <= bottom) {
      return ch.id
    }
  }
  return null
}

function getReferenceAgentAtCanvasPoint(
  clientX: number,
  clientY: number,
  canvas: HTMLCanvasElement,
  image: HTMLImageElement | null,
  office: OfficeState,
  themeId?: string,
  theme?: OfficeTheme,
): number | null {
  if (!image) return null
  const activeTheme = theme ?? getOfficeTheme(themeId)
  const point = mouseToReferenceBasePixel(clientX, clientY, canvas, image, activeTheme)
  if (!point) return null
  const rect = canvas.getBoundingClientRect()
  const viewport = computeReferenceViewport(rect.width, rect.height, image.naturalWidth, image.naturalHeight, activeTheme.referenceViewportMode)
  const referencePixelWidth = viewport.sourceWidth
  return getReferenceAgentAt(point, office, referencePixelWidth, themeId)
}

function cloneNavigationGraph(graph: OfficeNavigationGraph): OfficeNavigationGraph {
  return JSON.parse(JSON.stringify(graph)) as OfficeNavigationGraph
}

function cloneMapDefinition(map: OfficeMapDefinition): OfficeMapDefinition {
  return JSON.parse(JSON.stringify(map)) as OfficeMapDefinition
}

type MapCalibrationPoint =
  | { kind: 'waypoint'; id: string }
  | { kind: 'dock'; id: string }

type MapCalibrationLayer = 'walkable' | 'blocked' | 'occluder'
type HospitalWorkflowRouteKey = 'imaging' | 'lab' | 'pharmacy' | 'treatment'
type MapCalibrationMode = 'region' | 'route' | 'patrol'

const HOSPITAL_WORKFLOW_ROUTE_KEYS: HospitalWorkflowRouteKey[] = ['imaging', 'lab', 'pharmacy', 'treatment']
const HOSPITAL_WORKFLOW_ROUTE_LABELS: Record<HospitalWorkflowRouteKey, string> = {
  imaging: '影像',
  lab: '检验',
  pharmacy: '药房',
  treatment: '处置',
}

function appendMapCalibrationPolygonPoint(
  points: Array<{ x: number; y: number }>,
  point: { x: number; y: number },
): Array<{ x: number; y: number }> {
  return [...points, { x: Math.round(point.x), y: Math.round(point.y) }]
}

function appendHospitalWorkflowRoutePoint(
  map: OfficeMapDefinition,
  routeKey: HospitalWorkflowRouteKey,
  point: { x: number; y: number },
): OfficeMapDefinition {
  const next = cloneMapDefinition(map)
  const routes = { ...(next.hospitalWorkflowRoutes ?? {}) }
  routes[routeKey] = [...(routes[routeKey] ?? []), { x: Math.round(point.x), y: Math.round(point.y) }]
  next.hospitalWorkflowRoutes = routes
  return next
}

function popHospitalWorkflowRoutePoint(map: OfficeMapDefinition, routeKey: HospitalWorkflowRouteKey): OfficeMapDefinition {
  const next = cloneMapDefinition(map)
  const routes = { ...(next.hospitalWorkflowRoutes ?? {}) }
  routes[routeKey] = (routes[routeKey] ?? []).slice(0, -1)
  next.hospitalWorkflowRoutes = routes
  return next
}

function clearHospitalWorkflowRoute(map: OfficeMapDefinition, routeKey: HospitalWorkflowRouteKey): OfficeMapDefinition {
  const next = cloneMapDefinition(map)
  const routes = { ...(next.hospitalWorkflowRoutes ?? {}) }
  routes[routeKey] = []
  next.hospitalWorkflowRoutes = routes
  return next
}

function appendHospitalWorkflowPatrolStop(
  map: OfficeMapDefinition,
  routeKey: HospitalWorkflowRouteKey,
  point: { x: number; y: number },
): OfficeMapDefinition {
  const next = cloneMapDefinition(map)
  const stops = { ...(next.hospitalWorkflowPatrolStops ?? {}) }
  stops[routeKey] = [...(stops[routeKey] ?? []), { x: Math.round(point.x), y: Math.round(point.y) }]
  next.hospitalWorkflowPatrolStops = stops
  return next
}

function popHospitalWorkflowPatrolStop(map: OfficeMapDefinition, routeKey: HospitalWorkflowRouteKey): OfficeMapDefinition {
  const next = cloneMapDefinition(map)
  const stops = { ...(next.hospitalWorkflowPatrolStops ?? {}) }
  stops[routeKey] = (stops[routeKey] ?? []).slice(0, -1)
  next.hospitalWorkflowPatrolStops = stops
  return next
}

function clearHospitalWorkflowPatrolStops(map: OfficeMapDefinition, routeKey: HospitalWorkflowRouteKey): OfficeMapDefinition {
  const next = cloneMapDefinition(map)
  const stops = { ...(next.hospitalWorkflowPatrolStops ?? {}) }
  stops[routeKey] = []
  next.hospitalWorkflowPatrolStops = stops
  return next
}

function commitMapCalibrationPolygon(
  map: OfficeMapDefinition,
  layer: MapCalibrationLayer,
  points: Array<{ x: number; y: number }>,
): OfficeMapDefinition {
  if (points.length < 3) return map
  const next = cloneMapDefinition(map)
  const polygon = {
    id: `${layer}-${Date.now().toString(36)}`,
    points: points.map((point) => ({ x: Math.round(point.x), y: Math.round(point.y) })),
  }
  if (layer === 'walkable') next.walkablePolygons = [...next.walkablePolygons, polygon]
  if (layer === 'blocked') next.collisionPolygons = [...next.collisionPolygons, polygon]
  if (layer === 'occluder') {
    const zY = Math.min(...polygon.points.map((point) => point.y))
    next.occluders = [...next.occluders, { ...polygon, zY }]
  }
  return next
}

function findMapCalibrationPointNearPoint(
  map: OfficeMapDefinition,
  point: { x: number; y: number },
  maxDistance = 18,
): MapCalibrationPoint | null {
  let best: MapCalibrationPoint | null = null
  let bestDistance = maxDistance
  for (const waypoint of map.waypoints) {
    const distance = Math.hypot(waypoint.x - point.x, waypoint.y - point.y)
    if (distance <= bestDistance) {
      best = { kind: 'waypoint', id: waypoint.id }
      bestDistance = distance
    }
  }
  for (const [id, dock] of Object.entries(map.roleDocks)) {
    const distance = Math.hypot(dock.x - point.x, dock.y - point.y)
    if (distance <= bestDistance) {
      best = { kind: 'dock', id }
      bestDistance = distance
    }
  }
  return best
}

function updateMapCalibrationDraftPoint(
  map: OfficeMapDefinition,
  target: MapCalibrationPoint,
  point: { x: number; y: number },
): OfficeMapDefinition {
  const next = cloneMapDefinition(map)
  const x = Math.round(point.x)
  const y = Math.round(point.y)
  if (target.kind === 'waypoint') {
    next.waypoints = next.waypoints.map((waypoint) =>
      waypoint.id === target.id ? { ...waypoint, x, y } : waypoint
    )
  } else {
    const dock = next.roleDocks[target.id]
    if (dock) next.roleDocks[target.id] = { ...dock, x, y }
  }
  return next
}

function findNavigationNodeNearPoint(
  graph: OfficeNavigationGraph,
  point: { x: number; y: number },
  maxDistance = 18,
): string | null {
  let bestId: string | null = null
  let bestDistance = maxDistance
  for (const node of getNavigationNodes(graph)) {
    const distance = Math.hypot(node.x - point.x, node.y - point.y)
    if (distance <= bestDistance) {
      bestId = node.id
      bestDistance = distance
    }
  }
  return bestId
}

function updateNavigationDraftNode(
  graph: OfficeNavigationGraph,
  nodeId: string,
  point: { x: number; y: number },
): OfficeNavigationGraph {
  const next = cloneNavigationGraph(graph)
  const x = Math.round(point.x)
  const y = Math.round(point.y)
  const apply = (node: { id: string; x: number; y: number }) => {
    if (node.id !== nodeId) return
    node.x = x
    node.y = y
  }
  next.mainLoop.forEach(apply)
  for (const route of Object.values(next.roomBranches)) {
    apply(route.doorOutside)
    apply(route.doorInside)
    apply(route.standPoint)
  }
  return next
}

/** Detect ghost border tile (expansion zone) */
function getGhostBorderDirection(col: number, row: number, cols: number, rows: number): ExpandDirection | null {
  if (row === -1) return 'up'
  if (row === rows) return 'down'
  if (col === -1) return 'left'
  if (col === cols) return 'right'
  return null
}

function getLayoutContentBounds(layout: OfficeLayout): { minCol: number; maxCol: number; minRow: number; maxRow: number } {
  let minCol = layout.cols - 1
  let maxCol = 0
  let minRow = layout.rows - 1
  let maxRow = 0
  let hasContent = false

  for (let r = 0; r < layout.rows; r++) {
    for (let c = 0; c < layout.cols; c++) {
      if (layout.tiles[r * layout.cols + c] === TileType.VOID) continue
      hasContent = true
      if (c < minCol) minCol = c
      if (c > maxCol) maxCol = c
      if (r < minRow) minRow = r
      if (r > maxRow) maxRow = r
    }
  }

  for (const f of layout.furniture) {
    const entry = getCatalogEntry(f.type)
    const w = Math.max(1, entry?.footprintW ?? 1)
    const h = Math.max(1, entry?.footprintH ?? 1)
    hasContent = true
    if (f.col < minCol) minCol = f.col
    if (f.col + w - 1 > maxCol) maxCol = f.col + w - 1
    if (f.row < minRow) minRow = f.row
    if (f.row + h - 1 > maxRow) maxRow = f.row + h - 1
  }

  if (!hasContent) return { minCol: 0, maxCol: layout.cols - 1, minRow: 0, maxRow: layout.rows - 1 }
  return {
    minCol: Math.max(0, minCol),
    maxCol: Math.min(layout.cols - 1, maxCol),
    minRow: Math.max(0, minRow),
    maxRow: Math.min(layout.rows - 1, maxRow),
  }
}

const DESKTOP_CANVAS_ZOOM = 2.5
const MOBILE_CANVAS_ZOOM = 1.9
const MOBILE_MIN_ZOOM = 0.55
const MOBILE_MAX_ZOOM = 6
const MOBILE_FIT_PADDING_PX = 2
const MOBILE_TOP_EXTRA_TILES = 0.5
const MOBILE_VIEW_NUDGE_Y_PX = -10
const DESKTOP_TOP_EXTRA_TILES = 1.0
const DESKTOP_TOP_SAFE_PADDING_PX = 4
const CODE_SNIPPET_LIFETIME_SEC = 5.5
const SRE_BLACKWORD_MAX_FLOAT_DIST_PX = 320
const FLOATING_TICK_INTERVAL_DESKTOP_MS = 48
const FLOATING_TICK_INTERVAL_MOBILE_MS = 32
const AGENT_ACTIVITY_POLL_INTERVAL_MS = 1000
const GATEWAY_HEALTH_POLL_INTERVAL_MS = 10000
const GATEWAY_DEGRADED_LATENCY_MS = 1500
const GATEWAY_SRE_DOWN_FAIL_THRESHOLD = 2
const GATEWAY_SRE_DEGRADED_THRESHOLD = 2
const GATEWAY_SRE_RECOVERY_SUCCESS_THRESHOLD = 2

let cachedOfficeState: OfficeState | null = null
let cachedEditorState: EditorState | null = null
let cachedSavedLayout: OfficeLayout | null = null
let cachedPan: { x: number; y: number } = { x: 0, y: 0 }
let cachedIsEditMode = false
let spriteAssetsPromise: Promise<void> | null = null
let cachedAgents: AgentActivity[] = []
let cachedAgentIdMap = new Map<string, number>()
let cachedNextCharacterId = 1
let cachedPrevAgentStates = new Map<string, string>()
let cachedOfficeThemeId = DEFAULT_OFFICE_THEME_ID
let cachedPixelOfficeEngineId: PixelOfficeEngineId = 'openclaw'
let cachedHospitalWorkflowDemoEnabled = true

function ensureSpriteAssetsLoaded(): Promise<void> {
  if (!spriteAssetsPromise) {
    const assetLoad = Promise.all([loadCharacterPNGs(), loadWallPNG()]).then(() => undefined)
    const timeout = new Promise<void>((resolve) => {
      window.setTimeout(resolve, 2500)
    })
    spriteAssetsPromise = Promise.race([assetLoad, timeout]).then(() => undefined)
  }
  return spriteAssetsPromise
}

export default function PixelOfficePage() {
  const { t, locale } = useI18n()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const officeRef = useRef<OfficeState | null>(null)
  const editorRef = useRef<EditorState>(cachedEditorState ?? new EditorState())
  const agentIdMapRef = useRef<Map<string, number>>(new Map(cachedAgentIdMap))
  const nextIdRef = useRef<{ current: number }>({ current: cachedNextCharacterId })
  const zoomRef = useRef<number>(DESKTOP_CANVAS_ZOOM)
  const panRef = useRef<{ x: number; y: number }>(cachedPan)
  const savedLayoutRef = useRef<OfficeLayout | null>(cachedSavedLayout)
  const animationFrameIdRef = useRef<number | null>(null)
  const officeReadyRef = useRef<boolean>(false)
  const prevAgentStatesRef = useRef<Map<string, string>>(new Map(cachedPrevAgentStates))
  const seenSubagentEventKeysRef = useRef<Map<string, number>>(new Map())

  const [agents, setAgents] = useState<AgentActivity[]>(cachedAgents)
  const [hoveredAgentId, setHoveredAgentId] = useState<number | null>(null)
  const mousePosRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 })
  const agentStatsRef = useRef<Map<string, AgentStats>>(new Map())
  const configAgentsRef = useRef<Map<string, ConfigAgentCard>>(new Map())
  const contributionsRef = useRef<ContributionData | null>(null)
  const photographRef = useRef<HTMLImageElement | null>(null)
  const referenceBaseRef = useRef<HTMLImageElement | null>(null)
  const referenceBaseThemeIdRef = useRef<string | null>(null)
  const referenceBaseLoadFailedRef = useRef(false)
  const referenceAgentSpritesRef = useRef<ReferenceAgentSpriteSet[]>([])
  const gatewayRef = useRef<{ port: number; token?: string; host?: string }>({ port: 18789 })
  const gatewayHealthyRef = useRef<boolean>(true)
  const gatewaySreRef = useRef<{
    status: GatewaySreState
    error: string | null
    responseMs: number | null
    checkedAt: number | null
  }>({ status: 'unknown', error: null, responseMs: null, checkedAt: null })
  const gatewayDownStreakRef = useRef(0)
  const gatewayDegradedStreakRef = useRef(0)
  const gatewayHealthyStreakRef = useRef(0)
  const providerAccessModeRef = useRef<Record<string, 'auth' | 'api_key'>>({})
  const providersRef = useRef<Array<{ id: string; api: string; models: Array<{ id: string; name: string; contextWindow?: number }>; usedBy: Array<{ id: string; emoji: string; name: string }> }>>([])
  const [isEditMode, setIsEditMode] = useState(cachedIsEditMode)
  const [officeThemeId, setOfficeThemeId] = useState(cachedOfficeThemeId)
  const [showNavigationDebug, setShowNavigationDebug] = useState(false)
  const [engineId, setEngineId] = useState<PixelOfficeEngineId>(cachedPixelOfficeEngineId)
  const [hospitalWorkflowDemoEnabled, setHospitalWorkflowDemoEnabled] = useState(cachedHospitalWorkflowDemoEnabled)
  const [showNavigationEditor, setShowNavigationEditor] = useState(false)
  const [showMapCalibrationPanel, setShowMapCalibrationPanel] = useState(false)
  const [navigationDraft, setNavigationDraft] = useState<OfficeNavigationGraph | null>(null)
  const [mapCalibrationDraft, setMapCalibrationDraft] = useState<OfficeMapDefinition | null>(null)
  const [draggedNavigationNodeId, setDraggedNavigationNodeId] = useState<string | null>(null)
  const [draggedMapCalibrationPoint, setDraggedMapCalibrationPoint] = useState<MapCalibrationPoint | null>(null)
  const [mapCalibrationHoverPoint, setMapCalibrationHoverPoint] = useState<{ x: number; y: number } | null>(null)
  const [mapCalibrationMode, setMapCalibrationMode] = useState<MapCalibrationMode>('region')
  const [mapCalibrationLayer, setMapCalibrationLayer] = useState<MapCalibrationLayer>('blocked')
  const [mapCalibrationRouteKey, setMapCalibrationRouteKey] = useState<HospitalWorkflowRouteKey>('imaging')
  const [pendingMapPolygonPoints, setPendingMapPolygonPoints] = useState<Array<{ x: number; y: number }>>([])
  const [soundOn, setSoundOn] = useState(true)
  const [editorTick, setEditorTick] = useState(0)
  const [officeReady, setOfficeReady] = useState(false)
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null)
  const [hospitalChatSelectedAgentId, setHospitalChatSelectedAgentId] = useState<string | null>(null)
  const [hospitalChatMessages, setHospitalChatMessages] = useState<HospitalChatMessage[]>([])
  const [hospitalChatTyping, setHospitalChatTyping] = useState(false)
  const [fullscreenPhoto, setFullscreenPhoto] = useState(false)
  const [showImagingReview, setShowImagingReview] = useState(false)
  const [showModelPanel, setShowModelPanel] = useState(false)
  const [showTokenRank, setShowTokenRank] = useState(false)
  const [broadcasts, setBroadcasts] = useState<Array<{ id: number; emoji: string; text: string }>>([])
  const [showActivityHeatmap, setShowActivityHeatmap] = useState(false)
  const activityHeatmapRef = useRef<Array<{ agentId: string; grid: number[][] }> | null>(null)
  const [showPhonePanel, setShowPhonePanel] = useState(false)
  const [versionInfo, setVersionInfo] = useState<ReleaseInfo | null>(null)
  const [versionLoading, setVersionLoading] = useState(false)
  const [versionLoadFailed, setVersionLoadFailed] = useState(false)
  const [showIdleRank, setShowIdleRank] = useState(false)
  const [showBulletinTasks, setShowBulletinTasks] = useState(false)
  const [showReceptionDesk, setShowReceptionDesk] = useState(false)
  const [cachedModelTestResults, setCachedModelTestResults] = useState<Record<string, AgentModelTestResult | null> | null>(null)
  const [cachedPlatformTestResults, setCachedPlatformTestResults] = useState<Record<string, PlatformTestResult | null> | null>(null)
  const [cachedSessionTestResults, setCachedSessionTestResults] = useState<Record<string, AgentSessionTestResult | null> | null>(null)
  const [cachedDmSessionResults, setCachedDmSessionResults] = useState<Record<string, PlatformTestResult | null> | null>(null)
  const [referenceBaseReadyThemeId, setReferenceBaseReadyThemeId] = useState<string | null>(
    referenceBaseThemeIdRef.current,
  )
  const [referenceBaseLoadFailed, setReferenceBaseLoadFailed] = useState(false)
  const selectedAgentOpenedAtRef = useRef(0)
  const tokenRankOpenedAtRef = useRef(0)
  const modelPanelOpenedAtRef = useRef(0)
  const fullscreenPhotoOpenedAtRef = useRef(0)
  const [subagentCreatorInfo, setSubagentCreatorInfo] = useState<{ parentAgentId: string; x: number; y: number } | null>(null)
  const [serverTooltip, setServerTooltip] = useState<{ open: boolean; x: number; y: number }>({ open: false, x: 0, y: 0 })
  const idleRankRef = useRef<Array<{ agentId: string; onlineMinutes: number; activeMinutes: number; idleMinutes: number; idlePercent: number }> | null>(null)
  const floatingCommentsRef = useRef<Array<{ key: string; text: string; x: number; y: number; opacity: number }>>([])
  const floatingCodeRef = useRef<Array<{ key: string; text: string; x: number; y: number; opacity: number; kind?: 'default' | 'sre' }>>([])
  const floatingTickUpdatedAtRef = useRef<number>(0)
  const [floatingTick, setFloatingTick] = useState(0)
  const [isMobileViewport, setIsMobileViewport] = useState(false)
  const forceEditorUpdate = useCallback(() => setEditorTick(t => t + 1), [])
  const activeOfficeTheme = useMemo(() => getOfficeTheme(officeThemeId), [officeThemeId])
  const navigationGraphOverride = showNavigationEditor && navigationDraft ? navigationDraft : undefined
  const mapDefinitionOverride = showMapCalibrationPanel && mapCalibrationDraft ? mapCalibrationDraft : undefined
  const activeOfficeThemeForRender: OfficeTheme = useMemo(() => (
    navigationGraphOverride || mapDefinitionOverride
      ? { ...activeOfficeTheme, navigationGraph: navigationGraphOverride ?? activeOfficeTheme.navigationGraph, mapDefinition: mapDefinitionOverride ?? activeOfficeTheme.mapDefinition }
      : activeOfficeTheme
  ), [activeOfficeTheme, navigationGraphOverride, mapDefinitionOverride])
  const switchPixelOfficeEngine = useCallback((nextEngine: PixelOfficeEngineId) => {
    const normalized = normalizePixelOfficeEngine(nextEngine)
    if (normalized === engineId) return
    cachedPixelOfficeEngineId = normalized
    try {
      localStorage.setItem(PIXEL_OFFICE_ENGINE_STORAGE_KEY, normalized)
    } catch {}
    setEngineId(normalized)
    setSelectedAgentId(null)
    setHoveredAgentId(null)
    setAgents([])
    cachedAgents = []
    agentIdMapRef.current = new Map()
    cachedAgentIdMap = new Map()
    nextIdRef.current.current = 1
    cachedNextCharacterId = 1
    prevAgentStatesRef.current = new Map()
    cachedPrevAgentStates = new Map()
    activityHeatmapRef.current = null
    idleRankRef.current = null
    const office = officeRef.current
    if (office) {
      for (const id of Array.from(office.characters.keys())) {
        const ch = office.characters.get(id)
        if (ch && !ch.isCat && !ch.isLobster && !ch.isSystemRole) office.removeAgent(id)
      }
    }
  }, [engineId])

  const fetchVersionInfo = useCallback(async (forceLatest = false) => {
    setVersionLoading(true)
    setVersionLoadFailed(false)
    try {
      const url = forceLatest ? '/api/pixel-office/version?force=1' : '/api/pixel-office/version'
      const res = await fetch(url, { cache: 'no-store' })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = await res.json()
      if (!data || !data.tag) throw new Error('Invalid version payload')
      setVersionInfo(data)
    } catch {
      setVersionLoadFailed(true)
    } finally {
      setVersionLoading(false)
    }
  }, [])

  useEffect(() => {
    try {
      const saved = normalizePixelOfficeEngine(localStorage.getItem(PIXEL_OFFICE_ENGINE_STORAGE_KEY))
      cachedPixelOfficeEngineId = saved
      setEngineId(saved)
      const savedWorkflow = localStorage.getItem(HOSPITAL_WORKFLOW_DEMO_STORAGE_KEY)
      const workflowEnabled = savedWorkflow !== 'false'
      cachedHospitalWorkflowDemoEnabled = workflowEnabled
      setHospitalWorkflowDemoEnabled(workflowEnabled)
    } catch {}
  }, [])

  useEffect(() => {
    officeRef.current?.setHospitalWorkflowDemoEnabled(hospitalWorkflowDemoEnabled)
    try {
      localStorage.setItem(HOSPITAL_WORKFLOW_DEMO_STORAGE_KEY, hospitalWorkflowDemoEnabled ? 'true' : 'false')
    } catch {}
  }, [hospitalWorkflowDemoEnabled, officeReady])

  const refreshGatewayHealthSnapshot = useCallback(async () => {
    let rawStatus: GatewaySreState = 'down'
    let error: string | null = null
    let responseMs: number | null = null
    let checkedAt: number | null = null
    try {
      const res = await fetch('/api/gateway-health', { cache: 'no-store' })
      const data = await res.json()
      checkedAt = typeof data?.checkedAt === 'number' ? data.checkedAt : Date.now()
      responseMs = typeof data?.responseMs === 'number' ? data.responseMs : null
      error = typeof data?.error === 'string' ? data.error : null
      if (data?.status === 'healthy' || data?.status === 'degraded' || data?.status === 'down') {
        rawStatus = data.status
      } else if (!data?.ok) {
        rawStatus = 'down'
      } else if (typeof responseMs === 'number' && responseMs > GATEWAY_DEGRADED_LATENCY_MS) {
        rawStatus = 'degraded'
      } else {
        rawStatus = 'healthy'
      }
    } catch {
      rawStatus = 'down'
      error = 'fetch failed'
      checkedAt = Date.now()
    }

    const prev = gatewaySreRef.current.status
    let effective: GatewaySreState = prev

    if (rawStatus === 'down') {
      gatewayDownStreakRef.current += 1
      gatewayDegradedStreakRef.current = 0
      gatewayHealthyStreakRef.current = 0
      if (
        prev === 'unknown' ||
        prev === 'down' ||
        gatewayDownStreakRef.current >= GATEWAY_SRE_DOWN_FAIL_THRESHOLD
      ) {
        effective = 'down'
      }
    } else if (rawStatus === 'degraded') {
      gatewayDegradedStreakRef.current += 1
      gatewayDownStreakRef.current = 0
      gatewayHealthyStreakRef.current = 0
      if (
        prev === 'unknown' ||
        prev === 'degraded' ||
        gatewayDegradedStreakRef.current >= GATEWAY_SRE_DEGRADED_THRESHOLD
      ) {
        effective = 'degraded'
      }
    } else {
      gatewayHealthyStreakRef.current += 1
      gatewayDownStreakRef.current = 0
      gatewayDegradedStreakRef.current = 0
      if (prev === 'down' || prev === 'degraded') {
        if (gatewayHealthyStreakRef.current >= GATEWAY_SRE_RECOVERY_SUCCESS_THRESHOLD) {
          effective = 'healthy'
        }
      } else {
        effective = 'healthy'
      }
    }

    gatewaySreRef.current = {
      status: effective,
      error,
      responseMs,
      checkedAt,
    }
    gatewayHealthyRef.current = effective !== 'down'
    officeRef.current?.updateGatewaySreState({
      status: effective,
      error,
      responseMs,
      checkedAt,
    })
  }, [])

  // Update OfficeState locale when language changes or when office finishes loading
  useEffect(() => {
    if (officeReady) {
      officeRef.current?.setLocale(locale as 'zh-TW' | 'zh' | 'en')
    }
  }, [locale, officeReady])

  useEffect(() => {
    const mql = window.matchMedia("(max-width: 767px)")
    const apply = () => setIsMobileViewport(mql.matches)
    apply()
    mql.addEventListener("change", apply)
    return () => mql.removeEventListener("change", apply)
  }, [])

  useEffect(() => {
    officeReadyRef.current = officeReady
  }, [officeReady])

  useEffect(() => {
    const saved = localStorage.getItem(OFFICE_THEME_STORAGE_KEY)
    const theme = getOfficeTheme(saved)
    if (theme.id === officeThemeId) return
    cachedOfficeThemeId = theme.id
    cachedOfficeState = null
    cachedSavedLayout = null
    officeRef.current = null
    savedLayoutRef.current = null
    setOfficeReady(false)
    setOfficeThemeId(theme.id)
  }, [officeThemeId])

  const handleOfficeThemeChange = useCallback((nextThemeId: string) => {
    const nextTheme = getOfficeTheme(nextThemeId)
    if (nextTheme.id === activeOfficeTheme.id) return
    localStorage.setItem(OFFICE_THEME_STORAGE_KEY, nextTheme.id)
    cachedOfficeThemeId = nextTheme.id
    cachedOfficeState = null
    cachedSavedLayout = null
    cachedEditorState = null
    cachedPan = { x: 0, y: 0 }
    officeRef.current = null
    savedLayoutRef.current = null
    editorRef.current = new EditorState()
    panRef.current = { x: 0, y: 0 }
    setShowNavigationDebug(false)
    setShowNavigationEditor(false)
    setShowMapCalibrationPanel(false)
    setNavigationDraft(null)
    setMapCalibrationDraft(null)
    setDraggedNavigationNodeId(null)
    setDraggedMapCalibrationPoint(null)
    setMapCalibrationHoverPoint(null)
    setPendingMapPolygonPoints([])
    setOfficeReady(false)
    setOfficeThemeId(nextTheme.id)
  }, [activeOfficeTheme.id])

  // Load saved layout and sound preference
  useEffect(() => {
    let cancelled = false
    const themeAtStart = activeOfficeTheme
    const loadLayout = async () => {
      if (cachedOfficeState && cachedOfficeThemeId === themeAtStart.id) {
        officeRef.current = cachedOfficeState
        officeRef.current.setLocale(locale as 'zh-TW' | 'zh' | 'en')
        officeRef.current.setHospitalWorkflowDemoEnabled(hospitalWorkflowDemoEnabled)
        officeRef.current.updateGatewaySreState(gatewaySreRef.current)
        savedLayoutRef.current = cachedSavedLayout
        editorRef.current = cachedEditorState ?? editorRef.current
        panRef.current = cachedPan
        setIsEditMode(cachedIsEditMode)
        await ensureSpriteAssetsLoaded()
        if (cancelled || cachedOfficeThemeId !== themeAtStart.id) return
        setOfficeReady(true)
        return
      }
      try {
        const res = await fetch(`/api/pixel-office/layout?themeId=${encodeURIComponent(themeAtStart.id)}`)
        const data = await res.json()
        if (cancelled || cachedOfficeThemeId !== themeAtStart.id) return
        if (data.layout && data.layout.cols >= themeAtStart.layout.minCols && data.layout.rows >= themeAtStart.layout.minRows) {
          const migrated = migrateLayoutColors(data.layout)
          officeRef.current = new OfficeState(migrated, locale as 'zh-TW' | 'zh' | 'en', themeAtStart)
          savedLayoutRef.current = migrated
        } else {
          officeRef.current = new OfficeState(undefined, locale as 'zh-TW' | 'zh' | 'en', themeAtStart)
          savedLayoutRef.current = null
        }
      } catch {
        if (cancelled || cachedOfficeThemeId !== themeAtStart.id) return
        officeRef.current = new OfficeState(undefined, locale as 'zh-TW' | 'zh' | 'en', themeAtStart)
      }
      cachedOfficeState = officeRef.current
      cachedOfficeThemeId = themeAtStart.id
      officeRef.current?.setHospitalWorkflowDemoEnabled(hospitalWorkflowDemoEnabled)
      officeRef.current?.updateGatewaySreState(gatewaySreRef.current)
      cachedSavedLayout = savedLayoutRef.current
      await ensureSpriteAssetsLoaded()
      if (cancelled || cachedOfficeThemeId !== themeAtStart.id) return
      setOfficeReady(true)
    }
    loadLayout()

    const savedSound = localStorage.getItem('pixel-office-sound')
    if (savedSound !== null) {
      const enabled = savedSound !== 'false'
      setSoundOn(enabled)
      setSoundEnabled(enabled)
    }

    return () => {
      cancelled = true
      stopBackgroundMusic()
      if (cachedOfficeThemeId === themeAtStart.id) {
        cachedOfficeState = officeRef.current
        cachedEditorState = editorRef.current
        cachedSavedLayout = savedLayoutRef.current
        cachedPan = panRef.current
        cachedIsEditMode = editorRef.current.isEditMode
      }
      if (animationFrameIdRef.current !== null) {
        cancelAnimationFrame(animationFrameIdRef.current)
      }
    }
  }, [activeOfficeTheme, hospitalWorkflowDemoEnabled, locale])

  const syncCurrentAgentsToOffice = useCallback(() => {
    const office = officeRef.current
    if (!officeReady || !office) return
    const currentAgents = agents.length > 0 ? agents : cachedAgents
    if (currentAgents.length === 0) return

    for (const [agentId, charId] of Array.from(agentIdMapRef.current.entries())) {
      if (office.characters.has(charId)) continue
      agentIdMapRef.current.delete(agentId)
    }

    if (currentAgents !== agents) setAgents(currentAgents)
    syncAgentsToOffice(currentAgents, office, agentIdMapRef.current, nextIdRef.current)
    const profiles = resolveAgentVisualProfile.forAgentSet(currentAgents)
    const mainActive = currentAgents.some((agent, index) => {
      const profile = profiles[index] ?? resolveAgentVisualProfile(agent)
      return profile.roleKey === 'main' && (agent.state === 'working' || agent.state === 'waiting')
    })
    office.setHospitalWorkflowMainWorking(mainActive)
    cachedAgentIdMap = new Map(agentIdMapRef.current)
    cachedNextCharacterId = nextIdRef.current.current
  }, [activeOfficeTheme.id, agents, officeReady, officeThemeId])

  useEffect(() => {
    syncCurrentAgentsToOffice()
  }, [officeReady, officeThemeId, syncCurrentAgentsToOffice])

  useEffect(() => {
    if (soundOn) {
      void playBackgroundMusic()
    } else {
      stopBackgroundMusic()
    }
  }, [soundOn])

  useEffect(() => {
    cachedAgents = agents
  }, [agents])

  useEffect(() => {
    cachedAgentIdMap = new Map(agentIdMapRef.current)
    cachedNextCharacterId = nextIdRef.current.current
  }, [agents])

  useEffect(() => {
    cachedPrevAgentStates = new Map(prevAgentStatesRef.current)
  }, [agents])

  useEffect(() => {
    if (process.env.NODE_ENV === 'production') return
    const office = officeRef.current
    if (!office) return
    updatePixelOfficeDebugState(office, officeThemeId, agents)
  }, [agents, officeReady, officeThemeId, editorTick])

  // Game loop
  useEffect(() => {
    if (!canvasRef.current || !officeRef.current || !containerRef.current) return
    const canvas = canvasRef.current
    const office = officeRef.current
    const container = containerRef.current
    const editor = editorRef.current
    let lastTime = 0

    const render = (time: number) => {
      const dt = lastTime === 0 ? 0 : Math.min((time - lastTime) / 1000, 0.1)
      lastTime = time

      const width = container.clientWidth
      const height = container.clientHeight

      // Keep desktop zoom fixed. On mobile, fit the whole office into current viewport.
      if (isMobileViewport) {
        const layout = office.layout
        const rows = layout.rows
        const cols = layout.cols
        const baseW = cols * TILE_SIZE
        const topExtraTiles = MOBILE_TOP_EXTRA_TILES
        const fitW = Math.max(1, width - MOBILE_FIT_PADDING_PX * 2) / Math.max(1, baseW)
        const fitH = Math.max(1, height - MOBILE_FIT_PADDING_PX * 2) / Math.max(1, (rows + topExtraTiles) * TILE_SIZE)
        const fitZoom = Math.min(fitW, fitH)
        const nextZoom = Math.max(MOBILE_MIN_ZOOM, Math.min(MOBILE_MAX_ZOOM, fitZoom || MOBILE_CANVAS_ZOOM))
        zoomRef.current = nextZoom

        const mapH = rows * TILE_SIZE * nextZoom
        const centerOffsetY = (height - mapH) / 2
        const topExtraPx = topExtraTiles * TILE_SIZE * nextZoom
        const minPanY = MOBILE_FIT_PADDING_PX + topExtraPx - centerOffsetY
        const maxPanY = height - MOBILE_FIT_PADDING_PX - (centerOffsetY + mapH)
        const basePanY = minPanY > maxPanY ? minPanY : Math.min(maxPanY, Math.max(minPanY, 0))
        const targetPanY = Math.min(maxPanY, Math.max(minPanY - 16, basePanY + MOBILE_VIEW_NUDGE_Y_PX))
        panRef.current = { x: 0, y: Math.round(targetPanY) }
      } else {
        zoomRef.current = DESKTOP_CANVAS_ZOOM
        const layout = office.layout
        const rows = layout.rows
        const mapH = rows * TILE_SIZE * zoomRef.current
        const centerOffsetY = (height - mapH) / 2
        const topExtraPx = DESKTOP_TOP_EXTRA_TILES * TILE_SIZE * zoomRef.current
        const minPanY = topExtraPx + DESKTOP_TOP_SAFE_PADDING_PX - centerOffsetY
        const maxPanY = height - (centerOffsetY + mapH)
        const targetPanY = minPanY > maxPanY
          ? minPanY
          : Math.min(maxPanY, Math.max(minPanY, 0))
        const nextPanY = Math.round(targetPanY)
        if (panRef.current.x !== 0 || panRef.current.y !== nextPanY) {
          panRef.current = { x: 0, y: nextPanY }
        }
      }
      const dpr = window.devicePixelRatio || 1
      office.update(dt)
      updatePixelOfficeDebugState(office, officeThemeId, agents)

      canvas.width = width * dpr
      canvas.height = height * dpr
      canvas.style.width = `${width}px`
      canvas.style.height = `${height}px`

      const ctx = canvas.getContext('2d')
      if (ctx) {
        ctx.imageSmoothingEnabled = false
        ctx.scale(dpr, dpr)

        let editorRender: EditorRenderState | undefined
        if (editor.isEditMode) {
          const sel = editor.selectedFurnitureUid
          const selItem = sel ? office.layout.furniture.find(f => f.uid === sel) : null
          const selEntry = selItem ? getCatalogEntry(selItem.type) : null
          const ghostEntry = (editor.activeTool === EditTool.FURNITURE_PLACE)
            ? getCatalogEntry(editor.selectedFurnitureType) : null
          const showGhostBorder = editor.activeTool === EditTool.TILE_PAINT ||
            editor.activeTool === EditTool.WALL_PAINT || editor.activeTool === EditTool.ERASE

          editorRender = {
            showGrid: true,
            ghostSprite: ghostEntry?.sprite ?? null,
            ghostCol: editor.ghostCol,
            ghostRow: editor.ghostRow,
            ghostValid: editor.ghostValid,
            selectedCol: selItem?.col ?? 0,
            selectedRow: selItem?.row ?? 0,
            selectedW: selEntry?.footprintW ?? 0,
            selectedH: selEntry?.footprintH ?? 0,
            hasSelection: !!selItem,
            isRotatable: selItem ? isRotatable(selItem.type) : false,
            deleteButtonBounds: null,
            rotateButtonBounds: null,
            showGhostBorder,
            ghostBorderHoverCol: editor.ghostCol,
            ghostBorderHoverRow: editor.ghostRow,
          }
        }

        const readyReferenceBase = referenceBaseThemeIdRef.current === activeOfficeThemeForRender.id
          ? referenceBaseRef.current
          : null

        if (readyReferenceBase) {
          renderFrame(ctx, width, height, office.tileMap, office.furniture, office.getCharacters(),
            zoomRef.current, panRef.current.x, panRef.current.y,
            { selectedAgentId: null, hoveredAgentId, hoveredTile: null, seats: office.seats, characters: office.characters },
            editorRender, office.layout.tileColors, office.layout.cols, office.layout.rows,
            undefined,
            contributionsRef.current ?? undefined, photographRef.current ?? undefined,
            gatewayHealthyRef.current,
            readyReferenceBase,
            referenceAgentSpritesRef.current,
            activeOfficeThemeForRender,
            showNavigationDebug,
            office.getHospitalWorkflowCouriers())
          if (showMapCalibrationPanel && activeOfficeThemeForRender.mapDefinition?.hospitalWorkflowRoutes) {
            const viewport = computeReferenceViewport(width, height, readyReferenceBase.naturalWidth, readyReferenceBase.naturalHeight, activeOfficeTheme.referenceViewportMode)
            const sx = (x: number) => viewport.offsetX + (x - viewport.sourceX) * viewport.sourceScaleX
            const sy = (y: number) => viewport.offsetY + (y - viewport.sourceY) * viewport.sourceScaleY
            const routeColors: Record<HospitalWorkflowRouteKey, string> = {
              imaging: 'rgba(56, 189, 248, 0.95)',
              lab: 'rgba(34, 197, 94, 0.95)',
              pharmacy: 'rgba(251, 191, 36, 0.95)',
              treatment: 'rgba(248, 113, 113, 0.95)',
            }
            ctx.save()
            ctx.lineWidth = 3
            for (const key of HOSPITAL_WORKFLOW_ROUTE_KEYS) {
              const route = activeOfficeThemeForRender.mapDefinition.hospitalWorkflowRoutes[key] ?? []
              if (route.length === 0) continue
              ctx.strokeStyle = routeColors[key]
              ctx.fillStyle = routeColors[key]
              ctx.globalAlpha = key === mapCalibrationRouteKey ? 1 : 0.45
              ctx.beginPath()
              route.forEach((point, index) => {
                if (index === 0) ctx.moveTo(sx(point.x), sy(point.y))
                else ctx.lineTo(sx(point.x), sy(point.y))
              })
              ctx.stroke()
              for (const point of route) {
                ctx.beginPath()
                ctx.arc(sx(point.x), sy(point.y), 4, 0, Math.PI * 2)
                ctx.fill()
              }
            }
            const patrolStops = activeOfficeThemeForRender.mapDefinition.hospitalWorkflowPatrolStops ?? {}
            ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace'
            ctx.textAlign = 'center'
            ctx.textBaseline = 'middle'
            for (const key of HOSPITAL_WORKFLOW_ROUTE_KEYS) {
              const stops = patrolStops[key] ?? []
              if (stops.length === 0) continue
              ctx.fillStyle = routeColors[key]
              ctx.strokeStyle = 'rgba(15, 23, 42, 0.9)'
              ctx.globalAlpha = key === mapCalibrationRouteKey ? 1 : 0.5
              stops.forEach((point, index) => {
                const x = sx(point.x)
                const y = sy(point.y)
                ctx.beginPath()
                ctx.arc(x, y, 7, 0, Math.PI * 2)
                ctx.fill()
                ctx.lineWidth = 2
                ctx.stroke()
                ctx.fillStyle = 'rgba(255, 255, 255, 0.95)'
                ctx.fillText(String(index + 1), x, y + 0.5)
                ctx.fillStyle = routeColors[key]
              })
            }
            ctx.restore()
          }
          if (showMapCalibrationPanel && pendingMapPolygonPoints.length > 0) {
            const viewport = computeReferenceViewport(width, height, readyReferenceBase.naturalWidth, readyReferenceBase.naturalHeight, activeOfficeTheme.referenceViewportMode)
            const color = mapCalibrationLayer === 'walkable'
              ? 'rgba(34, 197, 94, 0.95)'
              : mapCalibrationLayer === 'blocked'
                ? 'rgba(248, 113, 113, 0.95)'
                : 'rgba(251, 191, 36, 0.95)'
            const sx = (x: number) => viewport.offsetX + (x - viewport.sourceX) * viewport.sourceScaleX
            const sy = (y: number) => viewport.offsetY + (y - viewport.sourceY) * viewport.sourceScaleY
            ctx.save()
            ctx.strokeStyle = color
            ctx.fillStyle = color.replace('0.95', '0.12')
            ctx.lineWidth = 2
            ctx.beginPath()
            pendingMapPolygonPoints.forEach((point, index) => {
              if (index === 0) ctx.moveTo(sx(point.x), sy(point.y))
              else ctx.lineTo(sx(point.x), sy(point.y))
            })
            if (pendingMapPolygonPoints.length >= 3) ctx.closePath()
            ctx.stroke()
            if (pendingMapPolygonPoints.length >= 3) ctx.fill()
            for (const point of pendingMapPolygonPoints) {
              ctx.beginPath()
              ctx.arc(sx(point.x), sy(point.y), 4, 0, Math.PI * 2)
              ctx.fill()
            }
            ctx.restore()
          }
        } else {
          ctx.fillStyle = '#070b14'
          ctx.fillRect(0, 0, width, height)
        }

        // Collect photo comment positions for DOM rendering
        const referenceBase = readyReferenceBase
        const referenceViewport = referenceBase
          ? computeReferenceViewport(width, height, referenceBase.naturalWidth, referenceBase.naturalHeight, activeOfficeTheme.referenceViewportMode)
          : null
        const baseScale = referenceViewport?.sourceScale ?? null
        const baseScaleX = referenceViewport?.sourceScaleX ?? baseScale
        const baseScaleY = referenceViewport?.sourceScaleY ?? baseScale
        const pan = panRef.current
        const cols = office.layout.cols
        const rows = office.layout.rows
        const zoom = referenceBase && baseScale
          ? referenceViewport!.width / (cols * TILE_SIZE)
          : zoomRef.current
        const mapW = referenceViewport ? referenceViewport.width : cols * TILE_SIZE * zoom
        const mapH = referenceViewport ? referenceViewport.height : rows * TILE_SIZE * zoom
        const ox = referenceViewport ? referenceViewport.offsetX : (width - mapW) / 2 + pan.x
        const oy = referenceViewport ? referenceViewport.offsetY : (height - mapH) / 2 + pan.y
        const lifetime = 4.0
        const items: Array<{ key: string; text: string; x: number; y: number; opacity: number }> = []
        const codeItems: Array<{ key: string; text: string; x: number; y: number; opacity: number; kind?: 'default' | 'sre' }> = []
        const workingCharIds = new Set<number>()
        for (const a of agents) {
          if (a.state !== 'working') continue
          const cid = agentIdMapRef.current.get(a.agentId)
          if (typeof cid === 'number') workingCharIds.add(cid)
        }
        for (const ch of office.getCharacters()) {
          if (ch.photoComments.length === 0) continue
          const visualX = ch.x + (ch.visualOffsetX ?? 0)
          const visualY = ch.y + (ch.visualOffsetY ?? 0)
          const isReferenceCharacter = ch.coordinateSpace === 'reference-image' && referenceBase && referenceViewport
          const coordScaleX = isReferenceCharacter ? (baseScaleX ?? zoom) : zoom
          const coordScaleY = isReferenceCharacter ? (baseScaleY ?? zoom) : zoom
          const anchorX = isReferenceCharacter ? ox + (visualX - referenceViewport.sourceX) * coordScaleX : ox + visualX * coordScaleX
          const anchorY = isReferenceCharacter ? oy + (visualY - referenceViewport.sourceY) * coordScaleY - 24 * zoom : oy + visualY * coordScaleY - 24 * zoom
          const totalDist = anchorY + 20
          for (let i = 0; i < ch.photoComments.length; i++) {
            const pc = ch.photoComments[i]
            const progress = pc.age / lifetime
            let alpha = 1.0
            if (pc.age < 0.3) alpha = pc.age / 0.3
            if (progress > 0.6) alpha = (1 - progress) / 0.4
            const floatY = progress * totalDist
            items.push({
              key: `${ch.id}-${i}-${pc.text}`,
              text: pc.text,
              x: anchorX + pc.x * zoom,
              y: anchorY - floatY,
              opacity: Math.max(0, alpha * 0.95),
            })
          }
        }
        for (const ch of office.getCharacters()) {
          const isSreBlackword =
            ch.systemRoleType === 'gateway_sre' &&
            ch.systemStatus === 'down' &&
            (ch.state === 'idle' || ch.state === 'type')
          if (ch.codeSnippets.length === 0) continue
          const visibleSnippets = isSreBlackword
            ? ch.codeSnippets
            : ch.codeSnippets.filter(s => !/先|恢复|网关|SLA|MTTR|熔断|降级|故障|告警|重启|监控|P99/i.test(s.text))
          if (visibleSnippets.length === 0) continue
          const visualX = ch.x + (ch.visualOffsetX ?? 0)
          const visualY = ch.y + (ch.visualOffsetY ?? 0)
          const isReferenceCharacter = ch.coordinateSpace === 'reference-image' && referenceBase && referenceViewport
          const coordScaleX = isReferenceCharacter ? (baseScaleX ?? zoom) : zoom
          const coordScaleY = isReferenceCharacter ? (baseScaleY ?? zoom) : zoom
          const anchorX = isReferenceCharacter ? ox + (visualX - referenceViewport.sourceX) * coordScaleX : ox + visualX * coordScaleX
          const anchorY = isReferenceCharacter ? oy + (visualY - referenceViewport.sourceY) * coordScaleY - (isSreBlackword ? 24 : 10) * zoom : oy + visualY * coordScaleY - (isSreBlackword ? 24 : 10) * zoom
          const floatDist = (isSreBlackword ? 18 : 14) * zoom
          const sideOffset = (isSreBlackword ? 16 : 12) * zoom
          for (let i = 0; i < visibleSnippets.length; i++) {
            const s = visibleSnippets[i]
            const progress = s.age / CODE_SNIPPET_LIFETIME_SEC
            if (progress <= 0 || progress >= 1) continue
            const alpha = progress < 0.15 ? progress / 0.15 : progress > 0.88 ? (1 - progress) / 0.12 : 1
            codeItems.push({
              key: `${ch.id}-code-${i}-${s.text}`,
              text: s.text,
              x: anchorX + sideOffset + s.x * zoom * 0.35,
              y: anchorY - progress * floatDist - i * 14,
              opacity: Math.max(0, alpha * 0.9),
              kind: isSreBlackword ? 'sre' : 'default',
            })
          }
        }
        floatingCommentsRef.current = items
        floatingCodeRef.current = codeItems
        const hasFloating = items.length > 0 || codeItems.length > 0
        const now = performance.now()
        const tickInterval = hasFloating
          ? (isMobileViewport ? FLOATING_TICK_INTERVAL_MOBILE_MS : FLOATING_TICK_INTERVAL_DESKTOP_MS)
          : 180
        if (now - floatingTickUpdatedAtRef.current >= tickInterval) {
          floatingTickUpdatedAtRef.current = now
          setFloatingTick(t => t + 1)
        }
      }
      animationFrameIdRef.current = requestAnimationFrame(render)
    }
    animationFrameIdRef.current = requestAnimationFrame(render)
    return () => {
      if (animationFrameIdRef.current !== null) cancelAnimationFrame(animationFrameIdRef.current)
    }
  }, [hoveredAgentId, editorTick, officeReady, agents, isMobileViewport])

  // Load GitHub contribution heatmap data (real → fallback mock)
  useEffect(() => {
    // 先设置 mock 保证立即有内容
    const mockWeeks = Array.from({ length: 52 }, () => ({
      days: Array.from({ length: 7 }, () => ({
        count: Math.random() < 0.25 ? 0 : Math.floor(Math.random() * 12),
        date: '',
      })),
    }))
    contributionsRef.current = { weeks: mockWeeks, username: 'mock' }

    // 异步拉取真实数据
    fetch('/api/pixel-office/contributions')
      .then(r => r.ok ? r.json() : null)
      .then(data => {
        if (data && data.weeks) {
          contributionsRef.current = data
        }
      })
      .catch(() => {})
  }, [])

  // Load photograph for right room wall
  useEffect(() => {
    const img = new Image()
    img.src = '/assets/pixel-office/photograph.webp'
    img.onload = () => { photographRef.current = img }
  }, [activeOfficeTheme, locale])

  // Reference art mode: keep the generated sci-fi base visually exact while
  // later layers can be rebuilt as separate interactive entities.
  useEffect(() => {
    const img = new Image()
    referenceBaseRef.current = null
    referenceBaseThemeIdRef.current = null
    referenceBaseLoadFailedRef.current = false
    setReferenceBaseReadyThemeId(null)
    setReferenceBaseLoadFailed(false)
    const themeIdAtStart = activeOfficeTheme.id
    img.src = withPixelOfficeAssetVersion(activeOfficeTheme.referenceBaseImagePath)
    img.onload = () => {
      if (themeIdAtStart !== activeOfficeTheme.id) return
      referenceBaseRef.current = img
      referenceBaseThemeIdRef.current = themeIdAtStart
      setReferenceBaseReadyThemeId(themeIdAtStart)
    }
    img.onerror = () => {
      referenceBaseLoadFailedRef.current = true
      setReferenceBaseLoadFailed(true)
      if (themeIdAtStart !== activeOfficeTheme.id || activeOfficeTheme.id === DEFAULT_OFFICE_THEME_ID) return
      const fallback = new Image()
        fallback.src = withPixelOfficeAssetVersion(getOfficeTheme(DEFAULT_OFFICE_THEME_ID).referenceBaseImagePath)
      fallback.onload = () => {
        if (themeIdAtStart !== activeOfficeTheme.id) return
        referenceBaseRef.current = fallback
        referenceBaseThemeIdRef.current = themeIdAtStart
        setReferenceBaseReadyThemeId(themeIdAtStart)
      }
    }

    const spriteBasePath = activeOfficeTheme.referenceAgentSpriteBasePath ?? '/assets/pixel-office/generated/agents/views'
    const spriteNames = activeOfficeTheme.referenceAgentSpriteNames ?? [
      'agent-main-blue',
      'agent-info-black',
      'agent-research-black',
      'agent-lounge-blue',
      'agent-delivery-purple',
      'agent-delivery-blond',
      'agent-build-mech',
      'agent-infra-operator',
      'agent-frontdesk',
    ]
    const spriteSets: ReferenceAgentSpriteSet[] = []
    referenceAgentSpritesRef.current = []
    let cancelled = false

    const commitSpriteSet = (set: Partial<ReferenceAgentSpriteSet>) => {
      if (cancelled || !set.front || !set.side || !set.back) return
      const completeSet = set as ReferenceAgentSpriteSet
      const index = spriteSets.findIndex(sprite => sprite.id === completeSet.id)
      if (index >= 0) spriteSets[index] = completeSet
      else spriteSets.push(completeSet)
      referenceAgentSpritesRef.current = [...spriteSets]
      setEditorTick(t => t + 1)
    }

    const loadSpriteImage = (src: string, attempt = 0): Promise<HTMLImageElement> => new Promise((resolve, reject) => {
      const sprite = new Image()
      sprite.onload = () => resolve(sprite)
      sprite.onerror = () => {
        if (attempt >= 2) {
          reject(new Error(`Failed to load sprite: ${src}`))
          return
        }
        window.setTimeout(() => {
          loadSpriteImage(src, attempt + 1).then(resolve).catch(reject)
        }, 120 * (attempt + 1))
      }
      sprite.src = src.includes('v=') ? src : withPixelOfficeAssetVersion(src)
    })

    const loadSpriteSet = async (name: string) => {
      const set: Partial<ReferenceAgentSpriteSet> = { id: name }
      const loadWalkFrames = async (view: 'side' | 'front' | 'back'): Promise<HTMLImageElement[]> => {
        const frames: HTMLImageElement[] = []
        const tryLoadFrame = async (frame: number): Promise<void> => {
          try {
            const sprite = await loadSpriteImage(withPixelOfficeAssetVersion(`${spriteBasePath}/${name}-walk-${view}-${frame}.png`))
            if (cancelled) return
            frames.push(sprite)
            await tryLoadFrame(frame + 1)
          } catch {
            return
          }
        }
        await tryLoadFrame(0)
        return frames
      }
      try {
        const [front, side, back] = await Promise.all([
          loadSpriteImage(`${spriteBasePath}/${name}-front.png`),
          loadSpriteImage(`${spriteBasePath}/${name}-side.png`),
          loadSpriteImage(`${spriteBasePath}/${name}-back.png`),
        ])
        if (cancelled) return
        set.front = front
        set.side = side
        set.back = back
        set.walkFront = front
        set.walkSide = side
        set.walkBack = back
        set.seatedFront = front
        set.seatedSide = side
        set.seatedBack = back
        commitSpriteSet(set)
      } catch (error) {
        console.warn(`Failed to load core reference sprites for ${name}:`, error)
        return
      }

      const optionalViews = [
        ['walk-front', (sprite: HTMLImageElement) => { set.walkFront = sprite }],
        ['walk-side', (sprite: HTMLImageElement) => { set.walkSide = sprite }],
        ['walk-back', (sprite: HTMLImageElement) => { set.walkBack = sprite }],
        ['working', (sprite: HTMLImageElement) => { set.working = sprite }],
        ['seated-front', (sprite: HTMLImageElement) => { set.seatedFront = sprite }],
        ['seated-side', (sprite: HTMLImageElement) => { set.seatedSide = sprite }],
        ['seated-back', (sprite: HTMLImageElement) => { set.seatedBack = sprite }],
      ] as const

      for (const [view, assign] of optionalViews) {
        try {
          const sprite = await loadSpriteImage(withPixelOfficeAssetVersion(`${spriteBasePath}/${name}-${view}.png`))
          if (cancelled) return
          assign(sprite)
          commitSpriteSet(set)
        } catch {
          commitSpriteSet(set)
        }
      }

      const [walkSideFrames, walkFrontFrames, walkBackFrames] = await Promise.all([
        loadWalkFrames('side'),
        loadWalkFrames('front'),
        loadWalkFrames('back'),
      ])
      if (cancelled) return
      if (walkSideFrames.length > 0) set.walkSideFrames = walkSideFrames
      if (walkFrontFrames.length > 0) set.walkFrontFrames = walkFrontFrames
      if (walkBackFrames.length > 0) set.walkBackFrames = walkBackFrames
      commitSpriteSet(set)
    }

    void (async () => {
      for (const name of spriteNames) {
        if (cancelled) return
        await loadSpriteSet(name)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [activeOfficeTheme])

  // Preload activity heatmap data
  useEffect(() => {
    fetch(`/api/activity-heatmap?${engineQuery(engineId)}`)
      .then(r => r.json())
      .then(data => { if (data.agents) activityHeatmapRef.current = data.agents })
      .catch(() => {})
  }, [engineId])

  // Preload version info
  useEffect(() => {
    void fetchVersionInfo()
  }, [fetchVersionInfo])

  // Preload idle rank data
  useEffect(() => {
    fetch(`/api/pixel-office/idle-rank?${engineQuery(engineId)}`)
      .then(r => r.ok ? r.json() : null)
      .then(data => { if (data && data.agents) idleRankRef.current = data.agents })
      .catch(() => {})
  }, [engineId])

  // Poll for agent activity + sound notification
  useEffect(() => {
    if (cachedAgents.length > 0) {
      setAgents(cachedAgents)
      if (officeRef.current && officeReadyRef.current) {
        syncAgentsToOffice(cachedAgents, officeRef.current, agentIdMapRef.current, nextIdRef.current)
      }
    }
    const fetchAgents = async () => {
      try {
        if (engineId === 'claude-code') {
          setAgents([])
          cachedAgents = []
          if (officeRef.current && officeReadyRef.current) {
            syncAgentsToOffice([], officeRef.current, agentIdMapRef.current, nextIdRef.current)
            officeRef.current.setHospitalWorkflowMainWorking(true)
          }
          prevAgentStatesRef.current = new Map()
          cachedPrevAgentStates = new Map()
          return
        }
        const res = await fetch(`/api/agent-activity?${engineQuery(engineId)}`, { cache: 'no-store' })
        const data = await res.json()
        const newAgents: AgentActivity[] = data.agents || []
        setAgents(newAgents)
        cachedAgents = newAgents

        const office = officeRef.current
        if (office && officeReadyRef.current) {
          syncAgentsToOffice(newAgents, office, agentIdMapRef.current, nextIdRef.current)
          const profiles = resolveAgentVisualProfile.forAgentSet(newAgents)
          const mainActive = newAgents.some((agent, index) => {
            const profile = profiles[index] ?? resolveAgentVisualProfile(agent)
            return profile.roleKey === 'main' && (agent.state === 'working' || agent.state === 'waiting')
          })
          office.setHospitalWorkflowMainWorking(mainActive)
          cachedAgentIdMap = new Map(agentIdMapRef.current)
          cachedNextCharacterId = nextIdRef.current.current

          const seen = seenSubagentEventKeysRef.current
          const now = Date.now()
          for (const [key, ts] of seen.entries()) {
            if (now - ts > 24 * 60 * 60 * 1000) seen.delete(key)
          }
          for (const agent of newAgents) {
            const parentCharId = agentIdMapRef.current.get(agent.agentId)
            if (typeof parentCharId !== 'number') continue
            if (!agent.subagents?.length) continue
            for (const sub of agent.subagents) {
              if (!sub.activityEvents?.length) continue
              const subKey = sub.sessionKey ? `${sub.sessionKey}::${sub.toolId}` : sub.toolId
              const subCharId = office.getSubagentId(parentCharId, subKey)
              if (subCharId == null) continue

              const orderedEvents = (sub.activityEvents || []).slice().sort((a, b) => a.at - b.at)
              let emittedNew = false
              for (const event of orderedEvents) {
                const uniq = `${agent.agentId}:${subKey}:${event.key}`
                if (seen.has(uniq)) continue
                seen.set(uniq, now)
                office.pushCodeSnippet(subCharId, event.text)
                emittedNew = true
              }

              // Fallback: if no parsed activity events yet, show subagent task label once.
              if (!emittedNew && orderedEvents.length === 0 && sub.label) {
                const fallbackUniq = `${agent.agentId}:${subKey}:label`
                if (!seen.has(fallbackUniq)) {
                  seen.set(fallbackUniq, now)
                  office.pushCodeSnippet(subCharId, `task: ${sub.label}`)
                }
              }
            }
          }
        }

        // Play sound when agent transitions to waiting
        for (const agent of newAgents) {
          const prev = prevAgentStatesRef.current.get(agent.agentId)
          if (agent.state === 'waiting' && prev && prev !== 'waiting') {
            playDoneSound()
          }
          // Broadcast notification on meaningful state transitions
          if (prev && prev !== agent.state) {
            if (agent.state === 'working' && prev !== 'working') {
              const bid = Date.now() + Math.random()
              setBroadcasts(b => [...b, { id: bid, emoji: agent.emoji, text: `${agent.emoji} ${agent.name} ${t('pixelOffice.broadcast.online')}` }])
              setTimeout(() => setBroadcasts(b => b.filter(x => x.id !== bid)), 5000)
            } else if (agent.state === 'offline' && prev === 'working') {
              const bid = Date.now() + Math.random()
              setBroadcasts(b => [...b, { id: bid, emoji: agent.emoji, text: `${agent.emoji} ${agent.name} ${t('pixelOffice.broadcast.offline')}` }])
              setTimeout(() => setBroadcasts(b => b.filter(x => x.id !== bid)), 5000)
            }
          }
        }
        const stateMap = new Map<string, string>()
        for (const a of newAgents) stateMap.set(a.agentId, a.state)
        prevAgentStatesRef.current = stateMap
        cachedPrevAgentStates = new Map(stateMap)
      } catch (e) {
        console.error('Failed to fetch agents:', e)
      }
    }
    fetchAgents()
    const interval = setInterval(fetchAgents, AGENT_ACTIVITY_POLL_INTERVAL_MS)
    return () => clearInterval(interval)
  }, [engineId, t])

  // Poll agent session stats from /api/config
  useEffect(() => {
    const fetchStats = async () => {
      try {
        const res = await fetch('/api/config')
        const data = await res.json()
        const map = new Map<string, { sessionCount: number; messageCount: number; totalTokens: number; todayAvgResponseMs: number; weeklyResponseMs: number[]; weeklyTokens: number[]; lastActive: number | null }>()
        const configMap = new Map<string, ConfigAgentCard>()
        const runtimeAgents = Array.isArray(data.runtimeAgents)
          ? data.runtimeAgents.filter((agent: any) => (agent.engineId || 'openclaw') === engineId)
          : (engineId === 'openclaw' ? (data.agents || []) : [])
        for (const agent of runtimeAgents) {
          const id = agent.displayId || agent.id
          const agentId = agent.agentId || agent.id
          configMap.set(id, {
            id,
            name: agent.name || agentId,
            emoji: agent.emoji || (engineId === 'hermes' ? '⚕' : '🤖'),
            model: agent.model || '',
            platforms: Array.isArray(agent.platforms) ? agent.platforms : [],
            session: agent.session || undefined,
          })
          if (agent.session) {
            map.set(id, {
              sessionCount: agent.session.sessionCount || 0,
              messageCount: agent.session.messageCount || 0,
              totalTokens: agent.session.totalTokens || 0,
              todayAvgResponseMs: agent.session.todayAvgResponseMs || 0,
              weeklyResponseMs: agent.session.weeklyResponseMs || [],
              weeklyTokens: agent.session.weeklyTokens || [],
              lastActive: agent.session.lastActive || null,
            })
          }
        }
        agentStatsRef.current = map
        configAgentsRef.current = configMap
        if (data.gateway) gatewayRef.current = { port: data.gateway.port || 18789, token: data.gateway.token, host: data.gateway.host }
        const runtimeProviders = Array.isArray(data.runtimeProviders)
          ? data.runtimeProviders.filter((provider: any) => (provider.engineId || 'openclaw') === engineId)
          : (engineId === 'openclaw' ? data.providers : [])
        if (runtimeProviders) {
          providersRef.current = runtimeProviders
          const accessModeMap: Record<string, 'auth' | 'api_key'> = {}
          for (const provider of runtimeProviders) {
            if (provider?.id && (provider.accessMode === 'auth' || provider.accessMode === 'api_key')) {
              accessModeMap[provider.id] = provider.accessMode
            }
          }
          providerAccessModeRef.current = accessModeMap
        }
      } catch {}
    }
    fetchStats()
    const interval = setInterval(fetchStats, 30000)
    return () => clearInterval(interval)
  }, [engineId])

  // Poll gateway health for server alarm lamp in Pixel Office
  useEffect(() => {
    void refreshGatewayHealthSnapshot()
    const interval = setInterval(refreshGatewayHealthSnapshot, GATEWAY_HEALTH_POLL_INTERVAL_MS)
    return () => clearInterval(interval)
  }, [refreshGatewayHealthSnapshot])

  useEffect(() => {
    if (!selectedAgentId) return
    try {
      const modelRaw = localStorage.getItem('agentTestResults')
      setCachedModelTestResults(modelRaw ? JSON.parse(modelRaw) : null)
    } catch {
      setCachedModelTestResults(null)
    }
    try {
      const platformRaw = localStorage.getItem('platformTestResults')
      setCachedPlatformTestResults(platformRaw ? JSON.parse(platformRaw) : null)
    } catch {
      setCachedPlatformTestResults(null)
    }
    try {
      const sessionRaw = localStorage.getItem('sessionTestResults')
      setCachedSessionTestResults(sessionRaw ? JSON.parse(sessionRaw) : null)
    } catch {
      setCachedSessionTestResults(null)
    }
    try {
      const dmRaw = localStorage.getItem('dmSessionResults')
      setCachedDmSessionResults(dmRaw ? JSON.parse(dmRaw) : null)
    } catch {
      setCachedDmSessionResults(null)
    }
  }, [selectedAgentId])

  // Keep gateway SRE head label aligned with current locale.
  useEffect(() => {
    if (!officeReady) return
    const office = officeRef.current
    if (!office) return
    const info = office.getGatewaySreInfo()
    if (!info) return
    const ch = office.characters.get(info.id)
    if (ch) ch.label = t('pixelOffice.gatewaySre.name')
  }, [officeReady, t])

  // ── Editor helpers ──────────────────────────────────────────
  const applyEdit = useCallback((newLayout: OfficeLayout) => {
    const office = officeRef.current
    const editor = editorRef.current
    if (!office) return
    if (newLayout === office.layout) return
    editor.pushUndo(office.layout)
    editor.clearRedo()
    editor.isDirty = true
    office.rebuildFromLayout(newLayout)
    forceEditorUpdate()
  }, [forceEditorUpdate])

  const handleUndo = useCallback(() => {
    const office = officeRef.current
    const editor = editorRef.current
    if (!office) return
    const prev = editor.popUndo()
    if (!prev) return
    editor.pushRedo(office.layout)
    office.rebuildFromLayout(prev)
    editor.isDirty = true
    editor.clearSelection()
    forceEditorUpdate()
  }, [forceEditorUpdate])

  const handleRedo = useCallback(() => {
    const office = officeRef.current
    const editor = editorRef.current
    if (!office) return
    const next = editor.popRedo()
    if (!next) return
    editor.pushUndo(office.layout)
    office.rebuildFromLayout(next)
    editor.isDirty = true
    editor.clearSelection()
    forceEditorUpdate()
  }, [forceEditorUpdate])

  const handleSave = useCallback(async () => {
    const office = officeRef.current
    const editor = editorRef.current
    if (!office) return
    try {
      await fetch('/api/pixel-office/layout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ layout: office.layout, themeId: activeOfficeTheme.id }),
      })
      savedLayoutRef.current = office.layout
      editor.isDirty = false
      forceEditorUpdate()
    } catch (e) {
      console.error('Failed to save layout:', e)
    }
  }, [forceEditorUpdate])

  const handleReset = useCallback(() => {
    const office = officeRef.current
    const editor = editorRef.current
    if (!office) return
    const defaultLayout = savedLayoutRef.current || createDefaultLayout()
    editor.pushUndo(office.layout)
    editor.clearRedo()
    office.rebuildFromLayout(defaultLayout)
    editor.isDirty = false
    editor.clearSelection()
    forceEditorUpdate()
  }, [forceEditorUpdate])

  const startNavigationEdit = useCallback(() => {
    const graph = activeOfficeTheme.navigationGraph
    if (!graph) return
    setShowNavigationDebug(true)
    setShowNavigationEditor(true)
    setNavigationDraft((current) => current ?? cloneNavigationGraph(graph))
  }, [activeOfficeTheme.navigationGraph])

  const exportNavigationDraft = useCallback(() => {
    const graph = navigationDraft
    if (!graph) return
    const json = JSON.stringify(graph, null, 2)
    void navigator.clipboard?.writeText(json).catch(() => undefined)
    console.log('navigationDraft', graph)
    window.alert('Navigation draft JSON 已复制到剪贴板，并已输出到控制台。')
  }, [navigationDraft])

  const exportMapDefinition = useCallback(() => {
    const map = mapCalibrationDraft ?? activeOfficeTheme.mapDefinition
    if (!map) return
    const json = JSON.stringify(map, null, 2)
    void navigator.clipboard?.writeText(json).catch(() => undefined)
    console.log('mapDefinition', map)
    window.alert('地图配置草稿 JSON 已复制到剪贴板，并已输出到控制台。')
  }, [activeOfficeTheme.mapDefinition, mapCalibrationDraft])

  const resetMapCalibrationDraft = useCallback(() => {
    const map = activeOfficeTheme.mapDefinition
    setMapCalibrationDraft(map ? cloneMapDefinition(map) : null)
    setDraggedMapCalibrationPoint(null)
    setMapCalibrationHoverPoint(null)
    setPendingMapPolygonPoints([])
  }, [activeOfficeTheme.mapDefinition])

  const resetNavigationDraft = useCallback(() => {
    const graph = activeOfficeTheme.navigationGraph
    setNavigationDraft(graph ? cloneNavigationGraph(graph) : null)
    setDraggedNavigationNodeId(null)
  }, [activeOfficeTheme.navigationGraph])

  // ── Mouse events ──────────────────────────────────────────
  const handleMouseMove = (e: React.MouseEvent) => {
    if (!canvasRef.current || !officeRef.current) return
    const office = officeRef.current
    const editor = editorRef.current
    const rect = canvasRef.current.getBoundingClientRect()
    mousePosRef.current = { x: e.clientX - rect.left, y: e.clientY - rect.top }
    const { col, row, worldX, worldY } = mouseToTile(e.clientX, e.clientY, canvasRef.current, office, zoomRef.current, panRef.current)

    if (showMapCalibrationPanel && mapCalibrationDraft) {
      const refPoint = mouseToReferenceBasePixel(e.clientX, e.clientY, canvasRef.current, referenceBaseRef.current, activeOfficeTheme)
      if (draggedMapCalibrationPoint && refPoint) {
        setMapCalibrationHoverPoint({ x: Math.round(refPoint.x), y: Math.round(refPoint.y) })
        setMapCalibrationDraft((current) => current
          ? updateMapCalibrationDraftPoint(current, draggedMapCalibrationPoint, refPoint)
          : current)
        if (canvasRef.current) canvasRef.current.style.cursor = 'grabbing'
        return
      }
      if (refPoint) {
        setMapCalibrationHoverPoint({ x: Math.round(refPoint.x), y: Math.round(refPoint.y) })
        const nearbyPoint = findMapCalibrationPointNearPoint(mapCalibrationDraft, refPoint)
        if (canvasRef.current) canvasRef.current.style.cursor = nearbyPoint ? 'grab' : 'default'
      } else {
        setMapCalibrationHoverPoint(null)
      }
      return
    }

    if (showNavigationEditor && navigationDraft) {
      const refPoint = mouseToReferenceBasePixel(e.clientX, e.clientY, canvasRef.current, referenceBaseRef.current, activeOfficeTheme)
      if (draggedNavigationNodeId && refPoint) {
        setNavigationDraft((current) => current
          ? updateNavigationDraftNode(current, draggedNavigationNodeId, refPoint)
          : current)
        if (canvasRef.current) canvasRef.current.style.cursor = 'grabbing'
        return
      }
      if (refPoint) {
        const nearbyNodeId = findNavigationNodeNearPoint(navigationDraft, refPoint)
        if (canvasRef.current) canvasRef.current.style.cursor = nearbyNodeId ? 'grab' : 'default'
      }
      return
    }

    if (editor.isEditMode) {
      if (serverTooltip.open) setServerTooltip((prev) => ({ ...prev, open: false }))
      // Update ghost preview
      if (editor.activeTool === EditTool.FURNITURE_PLACE) {
        const entry = getCatalogEntry(editor.selectedFurnitureType)
        if (entry) {
          const placementRow = entry.canPlaceOnWalls ? getWallPlacementRow(editor.selectedFurnitureType, row) : row
          editor.ghostCol = col
          editor.ghostRow = placementRow
          editor.ghostValid = canPlaceFurniture(office.layout, editor.selectedFurnitureType, col, placementRow)
        }
      } else if (editor.activeTool === EditTool.TILE_PAINT || editor.activeTool === EditTool.WALL_PAINT || editor.activeTool === EditTool.ERASE) {
        editor.ghostCol = col
        editor.ghostRow = row
        // Drag painting
        if (editor.isDragging && col >= 0 && col < office.layout.cols && row >= 0 && row < office.layout.rows) {
          if (editor.activeTool === EditTool.TILE_PAINT) {
            applyEdit(paintTile(office.layout, col, row, editor.selectedTileType, editor.floorColor))
          } else if (editor.activeTool === EditTool.WALL_PAINT) {
            const currentTile = office.layout.tiles[row * office.layout.cols + col]
            if (editor.wallDragAdding === null) {
              editor.wallDragAdding = currentTile !== TileType.WALL
            }
            if (editor.wallDragAdding && currentTile !== TileType.WALL) {
              applyEdit(paintTile(office.layout, col, row, TileType.WALL, editor.wallColor))
            } else if (!editor.wallDragAdding && currentTile === TileType.WALL) {
              applyEdit(paintTile(office.layout, col, row, TileType.FLOOR_1, editor.floorColor))
            }
          } else if (editor.activeTool === EditTool.ERASE) {
            applyEdit(paintTile(office.layout, col, row, TileType.VOID as TileTypeVal))
          }
        }
      } else {
        editor.ghostCol = col
        editor.ghostRow = row
      }

      // Drag-to-move furniture
      if (editor.dragUid) {
        const dx = col - editor.dragStartCol
        const dy = row - editor.dragStartRow
        if (!editor.isDragMoving && (Math.abs(dx) > 0 || Math.abs(dy) > 0)) {
          editor.isDragMoving = true
        }
        if (editor.isDragMoving) {
          const newCol = col - editor.dragOffsetCol
          const newRow = row - editor.dragOffsetRow
          const newLayout = moveFurniture(office.layout, editor.dragUid, newCol, newRow)
          if (newLayout !== office.layout) {
            office.rebuildFromLayout(newLayout)
            editor.isDirty = true
          }
        }
      }
    } else {
      // Normal mode: hover detection
      const refPoint = mouseToReferenceBasePixel(e.clientX, e.clientY, canvasRef.current, referenceBaseRef.current, activeOfficeTheme)
      const referenceAgentId = getReferenceAgentAtCanvasPoint(e.clientX, e.clientY, canvasRef.current, referenceBaseRef.current, office, activeOfficeTheme.id, activeOfficeTheme)
      const id = referenceAgentId ?? office.getCharacterAt(worldX, worldY)
      const lobsterId = office.getFirstLobsterAt(worldX, worldY)
      setHoveredAgentId(id)
      // Pointer cursor on camera furniture
      const tileX = worldX / TILE_SIZE
      const tileY = worldY / TILE_SIZE
      const onCamera = office.layout.furniture.some(f => {
        if (f.type !== 'camera') return false
        const entry = getCatalogEntry(f.type)
        if (!entry) return false
        return tileX >= f.col && tileX < f.col + entry.footprintW &&
               tileY >= f.row && tileY < f.row + entry.footprintH
      })
      const onPC = office.layout.furniture.some(f => {
        if (f.type !== 'pc') return false
        const entry = getCatalogEntry(f.type)
        if (!entry) return false
        return tileX >= f.col && tileX < f.col + entry.footprintW &&
               tileY >= f.row && tileY < f.row + entry.footprintH
      })
      const onLibrary = office.layout.furniture.some(f => {
        if (f.uid !== 'library-r') return false
        const entry = getCatalogEntry(f.type)
        if (!entry) return false
        return tileX >= f.col && tileX < f.col + entry.footprintW &&
               tileY >= f.row && tileY < f.row + entry.footprintH
      })
      const onWhiteboard = office.layout.furniture.some(f => {
        if (f.uid !== 'whiteboard-r') return false
        const entry = getCatalogEntry(f.type)
        if (!entry) return false
        return tileX >= f.col && tileX < f.col + entry.footprintW &&
               tileY >= f.row && tileY < f.row + entry.footprintH
      })
      const onClock = office.layout.furniture.some(f => {
        if (f.uid !== 'clock-r') return false
        const entry = getCatalogEntry(f.type)
        if (!entry) return false
        return tileX >= f.col && tileX < f.col + entry.footprintW &&
               tileY >= f.row && tileY < f.row + entry.footprintH
      })
      const onPhone = office.layout.furniture.some(f => {
        if (f.type !== 'phone') return false
        const entry = getCatalogEntry(f.type)
        if (!entry) return false
        return tileX >= f.col && tileX < f.col + entry.footprintW &&
               tileY >= f.row && tileY < f.row + entry.footprintH
      })
      const onSofa = office.layout.furniture.some(f => {
        if (f.type !== 'sofa') return false
        const entry = getCatalogEntry(f.type)
        if (!entry) return false
        return tileX >= f.col && tileX < f.col + entry.footprintW &&
               tileY >= f.row && tileY < f.row + entry.footprintH
      })
      const onServer = office.layout.furniture.some(f => {
        if (f.uid !== 'server-b-left' && f.type !== 'server_rack') return false
        const entry = getCatalogEntry(f.type)
        if (!entry) return false
        return tileX >= f.col && tileX < f.col + entry.footprintW &&
               tileY >= f.row && tileY < f.row + entry.footprintH
      })
      const onBulletin = isInRect(refPoint, activeOfficeTheme.hotspots.bulletin)
      const onReception = isInRect(refPoint, activeOfficeTheme.hotspots.reception)
      const onImagingReview = activeOfficeTheme.hotspots.imagingReview
        ? isInRect(refPoint, activeOfficeTheme.hotspots.imagingReview)
        : false
      const onPhoto = photographRef.current && tileX >= 10 && tileX < 17 && tileY >= -0.5 && tileY < 1
      if (canvasRef.current) canvasRef.current.style.cursor = (onCamera || onPC || onLibrary || onWhiteboard || onClock || onPhone || onSofa || onServer || onBulletin || onReception || onImagingReview || id !== null || lobsterId !== null || onPhoto) ? 'pointer' : 'default'
    }
  }

  const PHOTO_COUNT = 13
  const handleMouseDown = (e: React.MouseEvent) => {
    unlockAudio()
    if (soundOn) void playBackgroundMusic()
    if (!canvasRef.current || !officeRef.current) return
    const office = officeRef.current
    const editor = editorRef.current
    if (showMapCalibrationPanel && mapCalibrationDraft && e.button === 0) {
      const refPoint = mouseToReferenceBasePixel(e.clientX, e.clientY, canvasRef.current, referenceBaseRef.current, activeOfficeTheme)
      if (!refPoint) return
      setMapCalibrationHoverPoint({ x: Math.round(refPoint.x), y: Math.round(refPoint.y) })
      if (mapCalibrationMode === 'route') {
        setMapCalibrationDraft((current) => current
          ? appendHospitalWorkflowRoutePoint(current, mapCalibrationRouteKey, refPoint)
          : current)
        return
      }
      if (mapCalibrationMode === 'patrol') {
        setMapCalibrationDraft((current) => current
          ? appendHospitalWorkflowPatrolStop(current, mapCalibrationRouteKey, refPoint)
          : current)
        return
      }
      const point = findMapCalibrationPointNearPoint(mapCalibrationDraft, refPoint)
      if (point) {
        setDraggedMapCalibrationPoint(point)
        if (canvasRef.current) canvasRef.current.style.cursor = 'grabbing'
      } else {
        setPendingMapPolygonPoints((current) => appendMapCalibrationPolygonPoint(current, refPoint))
      }
      return
    }
    if (showNavigationEditor && navigationDraft && e.button === 0) {
      const refPoint = mouseToReferenceBasePixel(e.clientX, e.clientY, canvasRef.current, referenceBaseRef.current, activeOfficeTheme)
      if (!refPoint) return
      const nodeId = findNavigationNodeNearPoint(navigationDraft, refPoint)
      if (nodeId) {
        setDraggedNavigationNodeId(nodeId)
        if (canvasRef.current) canvasRef.current.style.cursor = 'grabbing'
      }
      return
    }
    if (!editor.isEditMode) {
      // Non-edit mode: check camera click or character click
      if (e.button === 0) {
        setSubagentCreatorInfo(null)
        const rect = canvasRef.current.getBoundingClientRect()
        const clickX = e.clientX - rect.left
        const clickY = e.clientY - rect.top
        const refPoint = mouseToReferenceBasePixel(e.clientX, e.clientY, canvasRef.current, referenceBaseRef.current, activeOfficeTheme)
        const { worldX, worldY } = mouseToTile(e.clientX, e.clientY, canvasRef.current, office, zoomRef.current, panRef.current)
        const tileX = worldX / TILE_SIZE
        const tileY = worldY / TILE_SIZE
        const clickedBulletin = isInRect(refPoint, activeOfficeTheme.hotspots.bulletin)
        const clickedReception = isInRect(refPoint, activeOfficeTheme.hotspots.reception)
        const clickedDashboardHotspot = activeOfficeTheme.hotspots.dashboard
          ? isInRect(refPoint, activeOfficeTheme.hotspots.dashboard)
          : false
        const clickedImagingReview = activeOfficeTheme.hotspots.imagingReview
          ? isInRect(refPoint, activeOfficeTheme.hotspots.imagingReview)
          : false
        const clickedServer = office.layout.furniture.some(f => {
          if (f.uid !== 'server-b-left' && f.type !== 'server_rack') return false
          const entry = getCatalogEntry(f.type)
          if (!entry) return false
          return tileX >= f.col && tileX < f.col + entry.footprintW &&
                 tileY >= f.row && tileY < f.row + entry.footprintH
        })
        if (!clickedServer && serverTooltip.open) {
          setServerTooltip((prev) => ({ ...prev, open: false }))
        }
        if (clickedBulletin) {
          setShowBulletinTasks(true)
          setShowReceptionDesk(false)
          setSelectedAgentId(null)
          return
        }
        if (clickedImagingReview) {
          setShowImagingReview(true)
          setSelectedAgentId(null)
          return
        }
        if (clickedReception) {
          setShowReceptionDesk(true)
          setShowBulletinTasks(false)
          setSelectedAgentId(null)
          return
        }
        const clickedCamera = office.layout.furniture.find(f => {
          if (f.type !== 'camera') return false
          const entry = getCatalogEntry(f.type)
          if (!entry) return false
          return tileX >= f.col && tileX < f.col + entry.footprintW &&
                 tileY >= f.row && tileY < f.row + entry.footprintH
        })
        if (clickedCamera && activeOfficeTheme.enablePhotographViewer !== false) {
          const idx = Math.floor(Math.random() * PHOTO_COUNT) + 1
          const img = new Image()
          img.src = `/assets/pixel-office/my-photographic-works/${idx}.webp`
          img.onload = () => { photographRef.current = img }
        } else if (clickedDashboardHotspot || (activeOfficeTheme.id !== 'hospital-office' && office.layout.furniture.some(f => {
          if (f.type !== 'pc') return false
          const entry = getCatalogEntry(f.type)
          if (!entry) return false
          return tileX >= f.col && tileX < f.col + entry.footprintW &&
                 tileY >= f.row && tileY < f.row + entry.footprintH
        }))) {
          // Click on PC — open gateway chat for main agent
          const gw = gatewayRef.current
          const sessionKey = 'agent:main:main'
          let chatUrl = buildGatewayUrl(gw.port, '/chat', { session: sessionKey }, gw.host)
          if (gw.token) chatUrl = buildGatewayUrl(gw.port, '/chat', { session: sessionKey, token: gw.token }, gw.host)
          window.open(chatUrl, '_blank')
        } else if (office.layout.furniture.some(f => {
          if (f.uid !== 'library-r') return false
          const entry = getCatalogEntry(f.type)
          if (!entry) return false
          return tileX >= f.col && tileX < f.col + entry.footprintW &&
                 tileY >= f.row && tileY < f.row + entry.footprintH
        })) {
          // Click on right bookshelf — show model panel
          modelPanelOpenedAtRef.current = performance.now()
          setShowModelPanel(true)
        } else if (office.layout.furniture.some(f => {
          if (f.uid !== 'whiteboard-r') return false
          const entry = getCatalogEntry(f.type)
          if (!entry) return false
          return tileX >= f.col && tileX < f.col + entry.footprintW &&
                 tileY >= f.row && tileY < f.row + entry.footprintH
        })) {
          // Click on right whiteboard — show token ranking
          tokenRankOpenedAtRef.current = performance.now()
          setShowTokenRank(true)
        } else if (office.layout.furniture.some(f => {
          if (f.uid !== 'clock-r') return false
          const entry = getCatalogEntry(f.type)
          if (!entry) return false
          return tileX >= f.col && tileX < f.col + entry.footprintW &&
                 tileY >= f.row && tileY < f.row + entry.footprintH
        })) {
          // Click on clock — show activity heatmap
          setShowActivityHeatmap(true)
          if (!activityHeatmapRef.current) {
            fetch(`/api/activity-heatmap?${engineQuery(engineId)}`)
              .then(r => r.json())
              .then(data => { if (data.agents) activityHeatmapRef.current = data.agents })
              .catch(() => {})
          }
        } else if (office.layout.furniture.some(f => {
          if (f.type !== 'phone') return false
          const entry = getCatalogEntry(f.type)
          if (!entry) return false
          return tileX >= f.col && tileX < f.col + entry.footprintW &&
                 tileY >= f.row && tileY < f.row + entry.footprintH
        })) {
          // Click on phone — show version info
          setShowPhonePanel(true)
          void fetchVersionInfo(true)
        } else if (office.layout.furniture.some(f => {
          if (f.type !== 'sofa') return false
          const entry = getCatalogEntry(f.type)
          if (!entry) return false
          return tileX >= f.col && tileX < f.col + entry.footprintW &&
                 tileY >= f.row && tileY < f.row + entry.footprintH
        })) {
          // Click on sofa — show idle rank
          setShowIdleRank(true)
        } else if (clickedServer) {
          // Click on server rack — show tooltip and refresh latest status
          setServerTooltip({ open: true, x: clickX, y: clickY })
          void refreshGatewayHealthSnapshot()
        } else if (photographRef.current && tileX >= 10 && tileX < 17 && tileY >= -0.5 && tileY < 1) {
          // Click on wall photograph — fullscreen view
          fullscreenPhotoOpenedAtRef.current = performance.now()
          setFullscreenPhoto(true)
        } else if (office.getFirstLobsterAt(worldX, worldY) !== null) {
          // Click on first lobster — toggle rage mode
          office.toggleFirstLobsterRage()
        } else {
          // Check character click
          const charId = getReferenceAgentAtCanvasPoint(e.clientX, e.clientY, canvasRef.current, referenceBaseRef.current, office, activeOfficeTheme.id, activeOfficeTheme) ?? office.getCharacterAt(worldX, worldY)
          if (charId !== null) {
            const map = agentIdMapRef.current
            let found = false
            for (const [aid, cid] of map.entries()) {
              if (cid === charId) {
                selectedAgentOpenedAtRef.current = performance.now()
                setSelectedAgentId(aid)
                found = true
                break
              }
            }
            if (!found) {
              const clickedCh = office.characters.get(charId)
              if (clickedCh?.systemRoleType === 'frontdesk') {
                setShowReceptionDesk(true)
                setSelectedAgentId(null)
              } else if (clickedCh?.systemRoleType === 'gateway_sre' && isMobileViewport) {
                setServerTooltip({ open: true, x: clickX, y: clickY })
                void refreshGatewayHealthSnapshot()
              } else if (clickedCh?.isSubagent && clickedCh.parentAgentId != null) {
                let parentAgentId: string | null = null
                for (const [aid, cid] of map.entries()) {
                  if (cid === clickedCh.parentAgentId) {
                    parentAgentId = aid
                    break
                  }
                }
                if (parentAgentId && isMobileViewport) {
                  setSubagentCreatorInfo({
                    parentAgentId,
                    x: clickX,
                    y: clickY,
                  })
                }
              }
              setSelectedAgentId(null)
            }
          } else {
            setSelectedAgentId(null)
          }
        }
      }
      return
    }
    const { col, row } = mouseToTile(e.clientX, e.clientY, canvasRef.current, office, zoomRef.current, panRef.current)

    if (e.button === 0) {
      // Left click
      const tool = editor.activeTool
      if (tool === EditTool.TILE_PAINT || tool === EditTool.WALL_PAINT || tool === EditTool.ERASE) {
        editor.isDragging = true
        editor.wallDragAdding = null

        // Check ghost border expansion
        const dir = getGhostBorderDirection(col, row, office.layout.cols, office.layout.rows)
        if (dir) {
          const result = expandLayout(office.layout, dir)
          if (result) {
            applyEdit(result.layout)
            office.rebuildFromLayout(result.layout, result.shift)
          }
          return
        }

        if (col >= 0 && col < office.layout.cols && row >= 0 && row < office.layout.rows) {
          if (tool === EditTool.TILE_PAINT) {
            applyEdit(paintTile(office.layout, col, row, editor.selectedTileType, editor.floorColor))
          } else if (tool === EditTool.WALL_PAINT) {
            const currentTile = office.layout.tiles[row * office.layout.cols + col]
            editor.wallDragAdding = currentTile !== TileType.WALL
            if (editor.wallDragAdding) {
              applyEdit(paintTile(office.layout, col, row, TileType.WALL, editor.wallColor))
            } else {
              applyEdit(paintTile(office.layout, col, row, TileType.FLOOR_1, editor.floorColor))
            }
          } else if (tool === EditTool.ERASE) {
            applyEdit(paintTile(office.layout, col, row, TileType.VOID as TileTypeVal))
          }
        }
      } else if (tool === EditTool.FURNITURE_PLACE) {
        if (editor.ghostValid && col >= 0) {
          const entry = getCatalogEntry(editor.selectedFurnitureType)
          if (entry) {
            const placementRow = entry.canPlaceOnWalls ? getWallPlacementRow(editor.selectedFurnitureType, row) : row
            const uid = `furn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
            const item = {
              uid, type: editor.selectedFurnitureType, col, row: placementRow,
              ...(editor.pickedFurnitureColor ? { color: editor.pickedFurnitureColor } : {}),
            }
            applyEdit(placeFurniture(office.layout, item))
          }
        }
      } else if (tool === EditTool.SELECT) {
        // Check if clicking on placed furniture
        const clickedItem = office.layout.furniture.find(f => {
          const entry = getCatalogEntry(f.type)
          if (!entry) return false
          return col >= f.col && col < f.col + entry.footprintW && row >= f.row && row < f.row + entry.footprintH
        })
        if (clickedItem) {
          editor.selectedFurnitureUid = clickedItem.uid
          editor.startDrag(clickedItem.uid, col, row, col - clickedItem.col, row - clickedItem.row)
        } else {
          editor.clearSelection()
        }
        forceEditorUpdate()
      } else if (tool === EditTool.EYEDROPPER) {
        if (col >= 0 && col < office.layout.cols && row >= 0 && row < office.layout.rows) {
          const idx = row * office.layout.cols + col
          const tile = office.layout.tiles[idx]
          if (tile !== TileType.WALL && tile !== TileType.VOID) {
            editor.selectedTileType = tile
            const color = office.layout.tileColors?.[idx]
            if (color) editor.floorColor = { ...color }
          } else if (tile === TileType.WALL) {
            const color = office.layout.tileColors?.[idx]
            if (color) editor.wallColor = { ...color }
            editor.activeTool = EditTool.WALL_PAINT
          }
          editor.activeTool = editor.activeTool === EditTool.EYEDROPPER ? EditTool.TILE_PAINT : editor.activeTool
          forceEditorUpdate()
        }
      } else if (tool === EditTool.FURNITURE_PICK) {
        const pickedItem = office.layout.furniture.find(f => {
          const entry = getCatalogEntry(f.type)
          if (!entry) return false
          return col >= f.col && col < f.col + entry.footprintW && row >= f.row && row < f.row + entry.footprintH
        })
        if (pickedItem) {
          editor.selectedFurnitureType = pickedItem.type
          editor.pickedFurnitureColor = pickedItem.color ? { ...pickedItem.color } : null
          editor.activeTool = EditTool.FURNITURE_PLACE
          forceEditorUpdate()
        }
      }
    }
  }

  const handleMouseUp = () => {
    if (draggedMapCalibrationPoint) {
      setDraggedMapCalibrationPoint(null)
      if (canvasRef.current) canvasRef.current.style.cursor = showMapCalibrationPanel ? 'grab' : 'default'
      return
    }
    if (draggedNavigationNodeId) {
      setDraggedNavigationNodeId(null)
      if (canvasRef.current) canvasRef.current.style.cursor = showNavigationEditor ? 'grab' : 'default'
      return
    }
    const editor = editorRef.current
    if (editor.isDragging) {
      editor.isDragging = false
      editor.wallDragAdding = null
    }
    if (editor.dragUid) {
      if (editor.isDragMoving) {
        // Commit the drag move to undo stack
        editor.isDirty = true
        forceEditorUpdate()
      }
      editor.clearDrag()
    }
  }

  const handleContextMenu = (e: React.MouseEvent) => {
    const editor = editorRef.current
    if (!editor.isEditMode) return
    e.preventDefault()
    if (!canvasRef.current || !officeRef.current) return
    const office = officeRef.current
    const { col, row } = mouseToTile(e.clientX, e.clientY, canvasRef.current, office, zoomRef.current, panRef.current)
    if (col >= 0 && col < office.layout.cols && row >= 0 && row < office.layout.rows) {
      applyEdit(paintTile(office.layout, col, row, TileType.VOID as TileTypeVal))
    }
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'mouse') return
    e.preventDefault()
    handleMouseMove({ clientX: e.clientX, clientY: e.clientY, button: 0 } as React.MouseEvent)
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'mouse') return
    e.preventDefault()
    if (e.currentTarget.setPointerCapture) e.currentTarget.setPointerCapture(e.pointerId)
    handleMouseDown({ clientX: e.clientX, clientY: e.clientY, button: 0 } as React.MouseEvent)
  }

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'mouse') return
    e.preventDefault()
    handleMouseUp()
  }

  // ── Keyboard events ──────────────────────────────────────────
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const editor = editorRef.current
      const office = officeRef.current
      if (!editor.isEditMode || !office) return

      if (e.key === 'r' || e.key === 'R') {
        if (editor.selectedFurnitureUid) {
          applyEdit(rotateFurniture(office.layout, editor.selectedFurnitureUid, e.shiftKey ? 'ccw' : 'cw'))
        }
      } else if (e.key === 't' || e.key === 'T') {
        if (editor.selectedFurnitureUid) {
          applyEdit(toggleFurnitureState(office.layout, editor.selectedFurnitureUid))
        }
      } else if (e.key === 'z' && (e.ctrlKey || e.metaKey) && !e.shiftKey) {
        e.preventDefault()
        handleUndo()
      } else if ((e.key === 'y' && (e.ctrlKey || e.metaKey)) || (e.key === 'z' && (e.ctrlKey || e.metaKey) && e.shiftKey)) {
        e.preventDefault()
        handleRedo()
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (editor.selectedFurnitureUid) {
          applyEdit(removeFurniture(office.layout, editor.selectedFurnitureUid))
          editor.clearSelection()
          forceEditorUpdate()
        }
      } else if (e.key === 'Escape') {
        // Multi-stage escape
        if (editor.activeTool === EditTool.FURNITURE_PICK) {
          editor.activeTool = EditTool.FURNITURE_PLACE
        } else if (editor.selectedFurnitureUid) {
          editor.clearSelection()
        } else if (editor.activeTool !== EditTool.SELECT) {
          editor.activeTool = EditTool.SELECT
        } else {
          editor.isEditMode = false
          setIsEditMode(false)
        }
        forceEditorUpdate()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [applyEdit, handleUndo, handleRedo, forceEditorUpdate])

  // Esc closes modal overlays in non-edit mode for keyboard accessibility.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || isEditMode) return
      if (fullscreenPhoto) {
        setFullscreenPhoto(false)
        return
      }
      if (showImagingReview) {
        setShowImagingReview(false)
        return
      }
      if (showIdleRank) {
        setShowIdleRank(false)
        return
      }
      if (showReceptionDesk) {
        setShowReceptionDesk(false)
        return
      }
      if (showBulletinTasks) {
        setShowBulletinTasks(false)
        return
      }
      if (showPhonePanel) {
        setShowPhonePanel(false)
        return
      }
      if (showActivityHeatmap) {
        setShowActivityHeatmap(false)
        return
      }
      if (showTokenRank) {
        setShowTokenRank(false)
        return
      }
      if (showModelPanel) {
        setShowModelPanel(false)
        return
      }
      if (subagentCreatorInfo) {
        setSubagentCreatorInfo(null)
        return
      }
      if (selectedAgentId) {
        setSelectedAgentId(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [fullscreenPhoto, isEditMode, selectedAgentId, showActivityHeatmap, showBulletinTasks, showIdleRank, showImagingReview, showModelPanel, showPhonePanel, showReceptionDesk, showTokenRank, subagentCreatorInfo])

  // ── Editor toolbar callbacks ──────────────────────────────────
  const handleToolChange = useCallback((tool: EditTool) => {
    editorRef.current.activeTool = tool
    editorRef.current.clearSelection()
    forceEditorUpdate()
  }, [forceEditorUpdate])

  const handleTileTypeChange = useCallback((type: TileTypeVal) => {
    editorRef.current.selectedTileType = type
    forceEditorUpdate()
  }, [forceEditorUpdate])

  const handleFloorColorChange = useCallback((color: FloorColor) => {
    editorRef.current.floorColor = color
    forceEditorUpdate()
  }, [forceEditorUpdate])

  const handleWallColorChange = useCallback((color: FloorColor) => {
    editorRef.current.wallColor = color
    forceEditorUpdate()
  }, [forceEditorUpdate])

  const handleFurnitureTypeChange = useCallback((type: string) => {
    editorRef.current.selectedFurnitureType = type
    forceEditorUpdate()
  }, [forceEditorUpdate])

  const handleSelectedFurnitureColorChange = useCallback((color: FloorColor | null) => {
    const editor = editorRef.current
    const office = officeRef.current
    if (!office || !editor.selectedFurnitureUid) return
    const newLayout = {
      ...office.layout,
      furniture: office.layout.furniture.map(f =>
        f.uid === editor.selectedFurnitureUid ? { ...f, color: color ?? undefined } : f
      ),
    }
    applyEdit(newLayout)
  }, [applyEdit])

  const toggleEditMode = useCallback(() => {
    const editor = editorRef.current
    editor.isEditMode = !editor.isEditMode
    if (!editor.isEditMode) {
      editor.reset()
    }
    setIsEditMode(editor.isEditMode)
  }, [])

  const toggleSound = useCallback(() => {
    const newVal = !isSoundEnabled()
    setSoundEnabled(newVal)
    setSoundOn(newVal)
    localStorage.setItem('pixel-office-sound', String(newVal))
    if (newVal) {
      void playBackgroundMusic()
    } else {
      stopBackgroundMusic()
    }
  }, [])

  // ── Hovered agent tooltip data ──────────────────────────────
  const getHoveredAgentInfo = useCallback(() => {
    if (hoveredAgentId === null) return null
    const map = agentIdMapRef.current
    let agentId: string | null = null
    for (const [aid, cid] of map.entries()) {
      if (cid === hoveredAgentId) { agentId = aid; break }
    }
    if (agentId) {
      const agent = agents.find(a => a.agentId === agentId)
      const stats = agentStatsRef.current.get(agentId)
      return { kind: 'agent' as const, agent, stats, isSubagent: false as const, parentAgentId: null as string | null }
    }

    const hoveredCharacter = officeRef.current?.characters.get(hoveredAgentId)
    if (hoveredCharacter?.isSubagent && hoveredCharacter.parentAgentId != null) {
      let parentAgentId: string | null = null
      for (const [aid, cid] of map.entries()) {
        if (cid === hoveredCharacter.parentAgentId) { parentAgentId = aid; break }
      }
      if (!parentAgentId) return null
      const parentAgent = agents.find(a => a.agentId === parentAgentId)
      if (!parentAgent) return null
      return {
        kind: 'subagent' as const,
        agent: parentAgent,
        stats: agentStatsRef.current.get(parentAgentId),
        isSubagent: true as const,
        parentAgentId,
      }
    }

    const gatewaySre = officeRef.current?.getGatewaySreInfo()
    if (gatewaySre && gatewaySre.id === hoveredAgentId) {
      return { kind: 'gatewaySre' as const, gatewaySre }
    }
    return null
  }, [hoveredAgentId, agents])

  const hoveredInfo = getHoveredAgentInfo()

  const editor = editorRef.current
  const selectedItem = editor.selectedFurnitureUid
    ? officeRef.current?.layout.furniture.find(f => f.uid === editor.selectedFurnitureUid) : null
  const modalOverlayClass = isMobileViewport
    ? "absolute inset-0 z-20 flex items-end justify-center bg-black/50"
    : "absolute inset-0 z-20 flex items-center justify-center bg-black/40"
  const modalPanelClass = (desktopWidth = "w-80", maxHeight = "max-h-[80%]") =>
    isMobileViewport
      ? `w-full ${maxHeight} overflow-y-auto rounded-t-2xl border-x border-t border-[var(--border)] bg-[var(--card)] shadow-2xl p-4 pb-6`
      : `${desktopWidth} ${maxHeight} overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-2xl p-4`
  const referenceBaseReady = referenceBaseReadyThemeId === activeOfficeTheme.id
  const showOfficeLoading = !officeReady || !referenceBaseReady
  const displayAgents = useMemo<AgentActivity[]>(() => {
    const expanded: AgentActivity[] = []
    for (const agent of agents) {
      expanded.push(agent)
      if (!agent.subagents?.length) continue
      for (const sub of agent.subagents) {
        const subKey = sub.sessionKey ? `${sub.sessionKey}::${sub.toolId}` : sub.toolId
        expanded.push({
          agentId: `subagent:${agent.agentId}:${subKey}`,
          name: `${t('pixelOffice.tempWorker')} ${agent.agentId}`,
          emoji: agent.emoji,
          state: 'working',
          lastActive: agent.lastActive,
        })
      }
    }
    return expanded
  }, [agents])

  const mobileAgentPages: AgentActivity[][] = []
  for (let i = 0; i < displayAgents.length; i += 9) {
    mobileAgentPages.push(displayAgents.slice(i, i + 9))
  }

  const selectedRuntimeAgent = selectedAgentId ? agents.find(a => a.agentId === selectedAgentId) : undefined
  const selectedConfigAgent = selectedAgentId ? configAgentsRef.current.get(selectedAgentId) : undefined
  const selectedAgentStats = selectedAgentId ? (agentStatsRef.current.get(selectedAgentId) ?? selectedConfigAgent?.session) : undefined
  const selectedCharacter = selectedAgentId
    ? officeRef.current?.characters.get(agentIdMapRef.current.get(selectedAgentId) ?? -1)
    : undefined
  const selectedHospitalRole = getHospitalRoleType(selectedRuntimeAgent, selectedConfigAgent, selectedCharacter)
  const selectedHospitalChatContext = useMemo<HospitalChatContext | null>(() => selectedAgentId
    ? {
        roleType: selectedHospitalRole,
        agentName: selectedConfigAgent?.name || selectedRuntimeAgent?.name || selectedAgentId,
        engineLabel: getPixelOfficeEngineLabel(engineId),
        state: normalizeRuntimeState(selectedRuntimeAgent?.state || 'offline'),
        model: selectedConfigAgent?.model || '',
        sessionCount: selectedAgentStats?.sessionCount ?? null,
        messageCount: selectedAgentStats?.messageCount ?? null,
        totalTokens: selectedAgentStats?.totalTokens ?? null,
        lastActive: selectedAgentStats?.lastActive ?? selectedRuntimeAgent?.lastActive ?? null,
        responseMs: selectedAgentStats?.todayAvgResponseMs ?? null,
      }
    : null, [engineId, selectedAgentId, selectedAgentStats, selectedConfigAgent, selectedHospitalRole, selectedRuntimeAgent])
  const selectedHospitalPrompts = selectedHospitalChatContext
    ? buildHospitalPresetPrompts(selectedHospitalChatContext.roleType)
    : []

  useEffect(() => {
    if (!selectedAgentId || activeOfficeTheme.id !== 'hospital-office' || !selectedHospitalChatContext) {
      setHospitalChatSelectedAgentId(null)
      setHospitalChatMessages([])
      setHospitalChatTyping(false)
      return
    }
    if (hospitalChatSelectedAgentId === selectedAgentId) return
    setHospitalChatSelectedAgentId(selectedAgentId)
    setHospitalChatMessages([buildHospitalWelcomeMessage(selectedHospitalChatContext)])
    setHospitalChatTyping(false)
  }, [activeOfficeTheme.id, hospitalChatSelectedAgentId, selectedAgentId, selectedHospitalChatContext])

  const askHospitalPresetPrompt = useCallback((prompt: HospitalPrompt, context: HospitalChatContext) => {
    const timestamp = Date.now()
    setHospitalChatMessages((current) => [
      ...current,
      { id: `user:${prompt.id}:${timestamp}`, from: 'user', text: prompt.userText },
    ])
    setHospitalChatTyping(true)
    window.setTimeout(() => {
      setHospitalChatMessages((current) => [
        ...current,
        { id: `agent:${prompt.id}:${Date.now()}`, from: 'agent', text: buildHospitalFakeReply(prompt.id, context) },
      ])
      setHospitalChatTyping(false)
    }, 360)
  }, [])

  const renderAgentChip = (agent: AgentActivity, mobileGrid = false) => {
    const isTempWorker = agent.agentId.startsWith('subagent:')
    const parentAgentIdFromKey = isTempWorker ? (agent.agentId.split(':')[1] || '') : ''
    const tempWorkerOwner = isTempWorker ? (agent.name.replace(new RegExp(`^${t('pixelOffice.tempWorker')}\\s*`), '') || parentAgentIdFromKey) : ''
    const chipTooltip = isTempWorker
      ? `${tempWorkerOwner} ${t('pixelOffice.tempWorker.createdBy')}`
      : `agent id：${agent.agentId}`
    const chipToneClass = isTempWorker
      ? 'bg-red-900/45 border-red-700/80 text-red-100 animate-pulse'
      : (
        agent.state === 'working' ? `pixel-agent-chip-working${isMobileViewport ? '' : ' animate-pulse'}` :
        agent.state === 'idle' ? `pixel-agent-chip-idle${isMobileViewport ? '' : ' animate-pulse'}` :
        'pixel-agent-chip-neutral'
      )
    return (
      <div key={agent.agentId} className="group relative overflow-visible">
        <div className={`pixel-agent-chip inline-flex h-8 items-center overflow-hidden rounded-lg border transition-colors ${
          mobileGrid ? 'w-full min-w-0 gap-1.5 px-2 py-1.5' : 'shrink-0 gap-2 px-3 py-1.5'
        } ${chipToneClass}`}
          title={chipTooltip}
          aria-label={chipTooltip}
          {...(agent.state === 'working'
            ? { style: { animationDuration: isTempWorker ? '0.9s' : '1.3s' } }
            : {})}
        >
          <span className={mobileGrid ? 'shrink-0 text-sm' : ''}>{agent.emoji}</span>
          {isTempWorker ? (
            <span className={`min-w-0 flex flex-col justify-center ${mobileGrid ? 'max-w-[4.6rem]' : 'max-w-[5.8rem]'} leading-none`}>
              <span className={`${mobileGrid ? 'text-[10px]' : 'text-[12px]'} truncate`}>{t('pixelOffice.tempWorker')}</span>
              <span className={`${mobileGrid ? 'text-[10px]' : 'text-[12px]'} truncate`}>{tempWorkerOwner}</span>
            </span>
          ) : (
            <span className={mobileGrid ? 'min-w-0 text-xs truncate' : 'text-sm'}>{agent.name}</span>
          )}
          {agent.state === 'working' && <span className={`pixel-agent-chip-state uppercase tracking-wider ${mobileGrid ? 'text-[9px] truncate' : 'text-[10px]'} ${isTempWorker ? 'text-red-100' : 'text-green-200'}`}>{t('pixelOffice.state.working')}</span>}
          {agent.state === 'idle' && <span className={`pixel-agent-chip-state uppercase tracking-wider ${mobileGrid ? 'text-[9px] truncate' : 'text-[10px]'}`}>{t('pixelOffice.state.idle')}</span>}
          {agent.state === 'offline' && <span className={`pixel-agent-chip-state uppercase tracking-wider ${mobileGrid ? 'text-[9px] truncate' : 'text-[10px]'}`}>{t('pixelOffice.state.offline')}</span>}
          {agent.state === 'waiting' && <span className={`pixel-agent-chip-state uppercase tracking-wider ${mobileGrid ? 'text-[9px] truncate' : 'text-[10px]'}`}>{t('pixelOffice.state.waiting')}</span>}
        </div>
        {!isMobileViewport && (
          <div className="pointer-events-none absolute left-1/2 top-0 z-20 -translate-x-1/2 -translate-y-[calc(100%+6px)] whitespace-nowrap rounded-md border border-[var(--border)] bg-[var(--card)]/95 px-2 py-1 text-[11px] text-[var(--text)] opacity-0 shadow-md transition-opacity duration-150 group-hover:opacity-100">
            {chipTooltip}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="relative flex flex-col overflow-hidden h-[calc(100dvh-3.5rem)] md:h-full">
      {/* Top bar: agent tags + controls */}
      <div className="flex flex-col gap-2 p-3 md:p-4 border-b border-[var(--border)]">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-bold text-[var(--text)]">{t('pixelOffice.title')}</span>
          <div className="flex gap-2">
            <label className="flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] px-2 py-1.5 text-xs text-[var(--text-muted)]">
              <span>Engine</span>
              <select
                value={engineId}
                onChange={(e) => switchPixelOfficeEngine(normalizePixelOfficeEngine(e.target.value))}
                className="bg-transparent text-[var(--text)] outline-none [color-scheme:light]"
                title="选择 AI 自动化代理引擎"
              >
                <option className="bg-white text-slate-950" value="openclaw">OpenClaw</option>
                <option className="bg-white text-slate-950" value="hermes">Hermes</option>
                <option className="bg-white text-slate-950" value="claude-code">Claude Code</option>
              </select>
            </label>
            <label className="flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] px-2 py-1.5 text-xs text-[var(--text-muted)]">
              <span>界面</span>
              <select
                value={activeOfficeTheme.id}
                onChange={(e) => handleOfficeThemeChange(e.target.value)}
                className="bg-transparent text-[var(--text)] outline-none [color-scheme:light]"
                title="选择像素办公室界面版本"
              >
                {officeThemes.map((theme) => (
                  <option className="bg-white text-slate-950" key={theme.id} value={theme.id}>{theme.name}</option>
                ))}
              </select>
            </label>
            <button onClick={toggleSound}
              className={`px-3 py-1.5 text-xs rounded-lg border transition-colors ${
                soundOn ? 'bg-[var(--accent)]/10 border-[var(--accent)]/30 text-[var(--accent)]'
                  : 'bg-[var(--card)] border-[var(--border)] text-[var(--text-muted)]'
              }`}>
              {soundOn ? '🔔' : '🔕'} {t('pixelOffice.sound')}
            </button>
            {activeOfficeTheme.navigationGraph && (
              <button onClick={() => setShowNavigationDebug(v => !v)}
                className={`px-3 py-1.5 text-xs rounded-lg border transition-colors ${
                  showNavigationDebug ? 'bg-cyan-500/10 border-cyan-400/40 text-cyan-200'
                    : 'bg-[var(--card)] border-[var(--border)] text-[var(--text-muted)]'
                }`}>
                导航
              </button>
            )}
            {activeOfficeTheme.mapDefinition && (
              <button onClick={() => {
                setShowMapCalibrationPanel(v => {
                  const next = !v
                  if (next) {
                    setShowNavigationDebug(true)
                    setMapCalibrationDraft(cloneMapDefinition(activeOfficeTheme.mapDefinition!))
                  } else {
                    setDraggedMapCalibrationPoint(null)
                    setMapCalibrationHoverPoint(null)
                    setPendingMapPolygonPoints([])
                  }
                  return next
                })
              }}
                className={`px-3 py-1.5 text-xs rounded-lg border transition-colors ${
                  showMapCalibrationPanel ? 'bg-amber-500/10 border-amber-400/50 text-amber-200'
                    : 'bg-[var(--card)] border-[var(--border)] text-[var(--text-muted)]'
                }`}>
                地图校准
              </button>
            )}
            {activeOfficeTheme.id === 'hospital-office' && (
              <button
                type="button"
                onClick={() => setHospitalWorkflowDemoEnabled(v => !v)}
                className={`px-3 py-1.5 text-xs rounded-lg border transition-colors ${
                  hospitalWorkflowDemoEnabled ? 'bg-emerald-500/10 border-emerald-400/45 text-emerald-200'
                    : 'bg-[var(--card)] border-[var(--border)] text-[var(--text-muted)]'
                }`}
                title="切换医院主题演示流转动画"
              >
                演示流转
              </button>
            )}
            {!activeOfficeTheme.mapDefinition && activeOfficeTheme.navigationGraph && showNavigationDebug && (
              <button onClick={showNavigationEditor ? () => setShowNavigationEditor(false) : startNavigationEdit}
                className={`px-3 py-1.5 text-xs rounded-lg border transition-colors ${
                  showNavigationEditor ? 'bg-amber-500/10 border-amber-400/50 text-amber-200'
                    : 'bg-[var(--card)] border-[var(--border)] text-[var(--text-muted)]'
                }`}>
                调试编辑
              </button>
            )}
            {soundOn && (
              <button onClick={skipToNextTrack}
                className="px-3 py-1.5 text-xs rounded-lg border transition-colors bg-[var(--card)] border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] hover:border-[var(--accent)]"
                title="下一首">
                ⏭
              </button>
            )}
            <button onClick={toggleEditMode}
              className={`px-3 py-1.5 text-xs rounded-lg border transition-colors ${
                isEditMode ? 'bg-[var(--accent)]/10 border-[var(--accent)]/30 text-[var(--accent)]'
                  : 'bg-[var(--card)] border-[var(--border)] text-[var(--text-muted)]'
              }`}>
              {isEditMode ? t('pixelOffice.exitEdit') : t('pixelOffice.editMode')}
            </button>
          </div>
        </div>
        <div className="md:hidden overflow-x-auto pb-1">
          {displayAgents.length === 0 ? (
            <div className="text-[var(--text-muted)] text-sm">{t('common.noData')}</div>
          ) : (
            <div className="flex gap-2 min-w-full snap-x snap-mandatory">
              {mobileAgentPages.map((page, pageIndex) => (
                <div key={`mobile-agent-page-${pageIndex}`} className="grid grid-cols-3 grid-rows-3 gap-2 min-w-full h-[8.4rem] shrink-0 snap-start">
                  {page.map((agent) => renderAgentChip(agent, true))}
                  {page.length < 9 && Array.from({ length: 9 - page.length }).map((_, i) => (
                    <div key={`mobile-agent-page-${pageIndex}-placeholder-${i}`} className="rounded-lg border border-transparent" />
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="hidden md:flex gap-2 flex-1 flex-wrap">
          <div className="flex items-center rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-xs font-semibold text-[var(--accent)]">
            {getPixelOfficeEngineLabel(engineId)} agents
          </div>
          {displayAgents.map((agent) => renderAgentChip(agent))}
          {displayAgents.length === 0 && (
            <div className="text-[var(--text-muted)] text-sm">{t('common.noData')}</div>
          )}
        </div>
      </div>

      {/* Canvas */}
      <div ref={containerRef} className="flex-1 relative overflow-hidden bg-[#1a1a2e]">
        <canvas ref={canvasRef}
          onMouseMove={handleMouseMove}
          onMouseDown={handleMouseDown} onMouseUp={handleMouseUp}
          onPointerMove={handlePointerMove}
          onPointerDown={handlePointerDown}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onContextMenu={handleContextMenu}
          className="w-full h-full"
          style={{ touchAction: 'none' }} />
        {showNavigationEditor && navigationDraft && (
          <div className="absolute right-3 top-3 z-20 w-72 rounded-lg border border-amber-400/40 bg-black/80 p-3 text-xs text-slate-100 shadow-xl">
            <div className="mb-2 font-semibold text-amber-200">临时导航编辑</div>
            <div className="mb-3 text-slate-300">
              拖动导航点调整位置。坐标按底图原始像素导出，不受浏览器缩放影响。
            </div>
            <div className="mb-3 rounded border border-slate-700 bg-slate-950/70 p-2 font-mono text-[11px] text-slate-300">
              {draggedNavigationNodeId ? `拖动: ${draggedNavigationNodeId}` : '悬停点后按住拖动'}
            </div>
            <div className="flex gap-2">
              <button onClick={exportNavigationDraft}
                className="rounded border border-cyan-400/40 bg-cyan-500/10 px-2 py-1 text-cyan-100">
                导出配置
              </button>
              <button onClick={resetNavigationDraft}
                className="rounded border border-slate-500/50 bg-slate-800 px-2 py-1 text-slate-100">
                重置
              </button>
              <button onClick={() => setShowNavigationEditor(false)}
                className="rounded border border-slate-500/50 bg-slate-800 px-2 py-1 text-slate-100">
                关闭
              </button>
            </div>
          </div>
        )}
        {showMapCalibrationPanel && activeOfficeTheme.mapDefinition && (
          <div className="absolute right-3 top-3 z-20 w-80 rounded-lg border border-amber-400/40 bg-black/80 p-3 text-xs text-slate-100 shadow-xl">
            <div className="mb-2 font-semibold text-amber-200">地图校准 · v2</div>
            <div className="mb-3 text-slate-300">
              拖动蓝色 waypoint 或绿色停靠点调整路线。当前只修改本地草稿，导出后我再写回配置。
            </div>
            <div className="mb-3 rounded border border-slate-700 bg-slate-950/70 p-2 font-mono text-[11px] text-slate-300">
              {draggedMapCalibrationPoint
                ? `拖动: ${draggedMapCalibrationPoint.kind}:${draggedMapCalibrationPoint.id}`
                : mapCalibrationMode === 'route'
                  ? `路线: ${HOSPITAL_WORKFLOW_ROUTE_LABELS[mapCalibrationRouteKey]}，点击添加路线点`
                  : mapCalibrationMode === 'patrol'
                    ? `巡检点: ${HOSPITAL_WORKFLOW_ROUTE_LABELS[mapCalibrationRouteKey]}，点击添加准确停顿点`
                  : '点击空白处添加区域顶点；悬停点后按住拖动'}
              <div className="mt-1 text-amber-100">
                源图坐标: {mapCalibrationHoverPoint ? `${mapCalibrationHoverPoint.x}, ${mapCalibrationHoverPoint.y}` : '-'}
              </div>
            </div>
            <div className="mb-3 rounded border border-slate-700 bg-slate-950/70 p-2">
              <div className="mb-2 text-slate-400">编辑模式</div>
              <div className="mb-3 grid grid-cols-2 gap-1">
                {[
                  ['region', '区域'],
                  ['route', '演示路线'],
                  ['patrol', '巡检点'],
                ].map(([mode, label]) => (
                  <button
                    key={mode}
                    onClick={() => setMapCalibrationMode(mode as MapCalibrationMode)}
                    className={`rounded border px-2 py-1 ${
                      mapCalibrationMode === mode
                        ? 'border-cyan-300 bg-cyan-500/20 text-cyan-100'
                        : 'border-slate-600 bg-slate-900 text-slate-300'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="mb-2 text-slate-400">区域图层</div>
              <div className="grid grid-cols-3 gap-1">
                {[
                  ['walkable', '可走'],
                  ['blocked', '阻挡'],
                  ['occluder', '遮挡'],
                ].map(([layer, label]) => (
                  <button
                    key={layer}
                    onClick={() => setMapCalibrationLayer(layer as MapCalibrationLayer)}
                    className={`rounded border px-2 py-1 ${
                      mapCalibrationLayer === layer
                        ? 'border-amber-300 bg-amber-500/20 text-amber-100'
                        : 'border-slate-600 bg-slate-900 text-slate-300'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="mt-2 font-mono text-[11px] text-slate-300">
                草稿顶点: {pendingMapPolygonPoints.length}
              </div>
              <div className="mt-2 flex gap-2">
                <button
                  onClick={() => {
                    setMapCalibrationDraft((current) => current
                      ? commitMapCalibrationPolygon(current, mapCalibrationLayer, pendingMapPolygonPoints)
                      : current)
                    setPendingMapPolygonPoints([])
                  }}
                  disabled={pendingMapPolygonPoints.length < 3}
                  className="rounded border border-amber-400/40 bg-amber-500/10 px-2 py-1 text-amber-100 disabled:opacity-40"
                >
                  完成区域
                </button>
                <button
                  onClick={() => setPendingMapPolygonPoints((current) => current.slice(0, -1))}
                  disabled={pendingMapPolygonPoints.length === 0}
                  className="rounded border border-slate-500/50 bg-slate-800 px-2 py-1 text-slate-100 disabled:opacity-40"
                >
                  撤销点
                </button>
                <button
                  onClick={() => setPendingMapPolygonPoints([])}
                  disabled={pendingMapPolygonPoints.length === 0}
                  className="rounded border border-slate-500/50 bg-slate-800 px-2 py-1 text-slate-100 disabled:opacity-40"
                >
                  清空
                </button>
              </div>
            </div>
            <div className="mb-3 rounded border border-slate-700 bg-slate-950/70 p-2">
              <div className="mb-2 text-slate-400">演示路线</div>
              <div className="grid grid-cols-4 gap-1">
                {HOSPITAL_WORKFLOW_ROUTE_KEYS.map((key) => (
                  <button
                    key={key}
                    onClick={() => {
                      setMapCalibrationMode('route')
                      setMapCalibrationRouteKey(key)
                    }}
                    className={`rounded border px-2 py-1 ${
                      mapCalibrationRouteKey === key
                        ? 'border-cyan-300 bg-cyan-500/20 text-cyan-100'
                        : 'border-slate-600 bg-slate-900 text-slate-300'
                    }`}
                  >
                    {HOSPITAL_WORKFLOW_ROUTE_LABELS[key]}
                  </button>
                ))}
              </div>
              <div className="mt-2 font-mono text-[11px] text-slate-300">
                当前点数: {((mapCalibrationDraft ?? activeOfficeTheme.mapDefinition).hospitalWorkflowRoutes?.[mapCalibrationRouteKey] ?? []).length}
              </div>
              <div className="mt-2 flex gap-2">
                <button
                  onClick={() => setMapCalibrationDraft((current) => current ? popHospitalWorkflowRoutePoint(current, mapCalibrationRouteKey) : current)}
                  className="rounded border border-slate-500/50 bg-slate-800 px-2 py-1 text-slate-100"
                >
                  撤销路线点
                </button>
                <button
                  onClick={() => setMapCalibrationDraft((current) => current ? clearHospitalWorkflowRoute(current, mapCalibrationRouteKey) : current)}
                  className="rounded border border-slate-500/50 bg-slate-800 px-2 py-1 text-slate-100"
                >
                  清空路线
                </button>
              </div>
            </div>
            <div className="mb-3 rounded border border-slate-700 bg-slate-950/70 p-2">
              <div className="mb-2 text-slate-400">巡检停顿点</div>
              <div className="grid grid-cols-4 gap-1">
                {HOSPITAL_WORKFLOW_ROUTE_KEYS.map((key) => (
                  <button
                    key={key}
                    onClick={() => {
                      setMapCalibrationMode('patrol')
                      setMapCalibrationRouteKey(key)
                    }}
                    className={`rounded border px-2 py-1 ${
                      mapCalibrationMode === 'patrol' && mapCalibrationRouteKey === key
                        ? 'border-emerald-300 bg-emerald-500/20 text-emerald-100'
                        : 'border-slate-600 bg-slate-900 text-slate-300'
                    }`}
                  >
                    {HOSPITAL_WORKFLOW_ROUTE_LABELS[key]}
                  </button>
                ))}
              </div>
              <div className="mt-2 font-mono text-[11px] text-slate-300">
                当前点数: {((mapCalibrationDraft ?? activeOfficeTheme.mapDefinition).hospitalWorkflowPatrolStops?.[mapCalibrationRouteKey] ?? []).length}
              </div>
              <div className="mt-1 text-[11px] text-slate-400">
                用于校准小助手停顿和场景交互位置；点位要贴近设备、药架、柜台、病床等真实物体。
              </div>
              <div className="mt-2 flex gap-2">
                <button
                  onClick={() => setMapCalibrationDraft((current) => current ? popHospitalWorkflowPatrolStop(current, mapCalibrationRouteKey) : current)}
                  className="rounded border border-slate-500/50 bg-slate-800 px-2 py-1 text-slate-100"
                >
                  撤销停顿点
                </button>
                <button
                  onClick={() => setMapCalibrationDraft((current) => current ? clearHospitalWorkflowPatrolStops(current, mapCalibrationRouteKey) : current)}
                  className="rounded border border-slate-500/50 bg-slate-800 px-2 py-1 text-slate-100"
                >
                  清空停顿点
                </button>
              </div>
            </div>
            <div className="mb-3 grid grid-cols-2 gap-2 text-[11px]">
              <div className="rounded border border-slate-700 bg-slate-950/70 p-2">
                <div className="text-slate-400">Waypoints</div>
                <div className="font-mono text-cyan-200">{(mapCalibrationDraft ?? activeOfficeTheme.mapDefinition).waypoints.length}</div>
              </div>
              <div className="rounded border border-slate-700 bg-slate-950/70 p-2">
                <div className="text-slate-400">Edges</div>
                <div className="font-mono text-cyan-200">{(mapCalibrationDraft ?? activeOfficeTheme.mapDefinition).edges.length}</div>
              </div>
              <div className="rounded border border-slate-700 bg-slate-950/70 p-2">
                <div className="text-slate-400">Walkable</div>
                <div className="font-mono text-cyan-200">{(mapCalibrationDraft ?? activeOfficeTheme.mapDefinition).walkablePolygons.length}</div>
              </div>
              <div className="rounded border border-slate-700 bg-slate-950/70 p-2">
                <div className="text-slate-400">Blocked</div>
                <div className="font-mono text-cyan-200">{(mapCalibrationDraft ?? activeOfficeTheme.mapDefinition).collisionPolygons.length}</div>
              </div>
            </div>
            <div className="flex gap-2">
              <button onClick={exportMapDefinition}
                className="rounded border border-cyan-400/40 bg-cyan-500/10 px-2 py-1 text-cyan-100">
                导出配置
              </button>
              <button onClick={() => setShowNavigationDebug(v => !v)}
                className="rounded border border-slate-500/50 bg-slate-800 px-2 py-1 text-slate-100">
                {showNavigationDebug ? '隐藏调试' : '显示调试'}
              </button>
              <button onClick={resetMapCalibrationDraft}
                className="rounded border border-slate-500/50 bg-slate-800 px-2 py-1 text-slate-100">
                重置
              </button>
              <button onClick={() => {
                setShowMapCalibrationPanel(false)
                setDraggedMapCalibrationPoint(null)
                setMapCalibrationHoverPoint(null)
                setPendingMapPolygonPoints([])
              }}
                className="rounded border border-slate-500/50 bg-slate-800 px-2 py-1 text-slate-100">
                关闭
              </button>
            </div>
          </div>
        )}
        {/* Floating photo comment DOM bubbles */}
        {floatingCommentsRef.current.map(fc => (
          <div key={fc.key} className="absolute pointer-events-none z-30 whitespace-nowrap"
            style={{
              left: 0,
              top: 0,
              opacity: fc.opacity,
              transform: `translate3d(${fc.x}px, ${fc.y}px, 0) translateX(-50%)`,
              willChange: 'transform, opacity',
            }}>
            <span className="inline-block px-3 py-1 rounded-full text-sm font-bold"
              style={{ backgroundColor: 'rgba(0,0,0,0.8)', color: '#FFD700' }}>
              {fc.text}
            </span>
          </div>
        ))}
        {/* Floating code snippets stay in the same coordinate space as the canvas. */}
        {floatingCodeRef.current.map(fc => (
          <div key={fc.key} className="absolute pointer-events-none z-40 whitespace-nowrap"
            style={{
              left: 0,
              top: 0,
              opacity: fc.opacity,
              transform: `translate3d(${fc.x}px, ${fc.y}px, 0) translateX(-50%)`,
              willChange: 'transform, opacity',
            }}>
            <span
              className="inline-block px-2 py-0.5 rounded-md text-sm font-mono font-semibold"
              style={{
                backgroundColor: fc.kind === 'sre' ? 'rgba(28,6,6,0.9)' : 'rgba(0,0,0,0.72)',
                color: fc.kind === 'sre' ? '#DC2626' : '#4ade80',
                border: fc.kind === 'sre' ? '1px solid rgba(127,29,29,0.85)' : '1px solid transparent',
              }}
            >
              {fc.text}
            </span>
          </div>
        ))}
        {showOfficeLoading && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#1a1a2e]/85 pointer-events-none">
            <div className="px-4 py-2 rounded-lg border border-[var(--border)] bg-[var(--card)] text-sm text-[var(--text-muted)]">
              {referenceBaseLoadFailed ? t('common.loadError') : t('pixelOffice.loading')}
            </div>
          </div>
        )}

        {/* Broadcast notifications */}
        {broadcasts.length > 0 && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-10 flex flex-col gap-2 pointer-events-none">
            {broadcasts.map(b => (
              <div key={b.id} className="px-4 py-2 rounded-full bg-black/70 text-white text-sm font-medium backdrop-blur-sm shadow-lg whitespace-nowrap"
                style={{ animation: 'broadcastIn 0.3s ease-out, broadcastOut 0.5s ease-in 4.5s forwards' }}>
                {b.text}
              </div>
            ))}
          </div>
        )}
        <style>{`
          @keyframes broadcastIn { from { opacity: 0; transform: translateY(-12px); } to { opacity: 1; transform: translateY(0); } }
          @keyframes broadcastOut { from { opacity: 1; } to { opacity: 0; transform: translateY(-8px); } }
        `}</style>

        {/* Agent hover tooltip */}
        {hoveredInfo && !isEditMode && !selectedAgentId && !isMobileViewport && (
          <div className="absolute pointer-events-none z-10 px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--card)]/95 backdrop-blur-sm text-xs shadow-lg"
            style={{ left: Math.min(mousePosRef.current.x + 12, (containerRef.current?.clientWidth || 300) - 180), top: mousePosRef.current.y + 12 }}>
            {hoveredInfo.kind === 'gatewaySre' ? (
              <>
                <div className="flex items-center gap-1.5 mb-1.5">
                  <span>🧯</span>
                  <span className="font-semibold text-[var(--text)]">{t('pixelOffice.gatewaySre.name')}</span>
                </div>
                <div className="space-y-0.5 text-[var(--text-muted)]">
                  <div className="flex justify-between gap-4">
                    <span>{t('pixelOffice.gatewaySre.statusLabel')}</span>
                    <span className="text-[var(--text)]">{t(`pixelOffice.gatewaySre.status.${hoveredInfo.gatewaySre.status}`)}</span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span>{t('pixelOffice.gatewaySre.responseMs')}</span>
                    <span className="text-[var(--text)]">{hoveredInfo.gatewaySre.responseMs != null ? `${hoveredInfo.gatewaySre.responseMs}ms` : '--'}</span>
                  </div>
                  {hoveredInfo.gatewaySre.error && (
                    <div className="text-red-300">{hoveredInfo.gatewaySre.error}</div>
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center gap-1.5 mb-1.5">
                  <span>{hoveredInfo.agent?.emoji}</span>
                  <span className="font-semibold text-[var(--text)]">{hoveredInfo.isSubagent ? t('pixelOffice.tempWorker') : hoveredInfo.agent?.name}</span>
                </div>
                {hoveredInfo.isSubagent ? (
                  <div className="text-[var(--text-muted)]">
                    {(hoveredInfo.parentAgentId || 'unknown')} {t('pixelOffice.tempWorker.createdBy')}
                  </div>
                ) : (
                  <div className="space-y-0.5 text-[var(--text-muted)]">
                    <div className="flex justify-between gap-4"><span>{t('agent.sessionCount')}</span><span className="text-[var(--text)]">{hoveredInfo.stats?.sessionCount ?? '--'}</span></div>
                    <div className="flex justify-between gap-4"><span>{t('agent.messageCount')}</span><span className="text-[var(--text)]">{hoveredInfo.stats?.messageCount ?? '--'}</span></div>
                    <div className="flex justify-between gap-4"><span>{t('agent.tokenUsage')}</span><span className="text-[var(--text)]">{hoveredInfo.stats ? formatTokens(hoveredInfo.stats.totalTokens) : '--'}</span></div>
                    <div className="flex justify-between gap-4"><span>{t('agent.todayAvgResponse')}</span><span className="text-[var(--text)]">{hoveredInfo.stats?.todayAvgResponseMs ? `${(hoveredInfo.stats.todayAvgResponseMs / 1000).toFixed(1)}s` : '--'}</span></div>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* Server click tooltip */}
        {serverTooltip.open && !isEditMode && !selectedAgentId && (() => {
          const snapshot = gatewaySreRef.current
          const status = snapshot.status === 'healthy' || snapshot.status === 'degraded' || snapshot.status === 'down'
            ? snapshot.status
            : 'unknown'
          const statusColor =
            status === 'healthy' ? 'text-green-400'
            : status === 'degraded' ? 'text-yellow-400'
            : status === 'down' ? 'text-red-400'
            : 'text-[var(--text-muted)]'
          const tooltipLeft = Math.max(8, Math.min(serverTooltip.x + 12, (containerRef.current?.clientWidth || 300) - (isMobileViewport ? 220 : 200)))
          const tooltipTop = Math.max(8, serverTooltip.y + 12)
          return (
            <div
              className="absolute pointer-events-auto z-10 px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--card)]/95 backdrop-blur-sm text-xs shadow-lg"
              style={{ left: tooltipLeft, top: tooltipTop }}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                className="absolute right-1.5 top-1.5 text-[10px] leading-none text-[var(--text-muted)] hover:text-[var(--text)]"
                onClick={() => setServerTooltip((prev) => ({ ...prev, open: false }))}
                aria-label={t('common.close')}
                title={t('common.close')}
              >
                ×
              </button>
              <div className="flex items-center gap-1.5 mb-1.5">
                <span>🖥️</span>
                <span className="font-semibold text-[var(--text)]">Gateway Server</span>
              </div>
              <div className="space-y-0.5 text-[var(--text-muted)]">
                <div className="flex justify-between gap-4">
                  <span>{t('pixelOffice.gatewaySre.statusLabel')}</span>
                  <span className={statusColor}>{t(`pixelOffice.serverStatus.${status}`)}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span>{t('pixelOffice.gatewaySre.responseMs')}</span>
                  <span className="text-[var(--text)]">{snapshot.responseMs != null ? `${snapshot.responseMs}ms` : '--'}</span>
                </div>
                {snapshot.error && (
                  <div className="text-red-300">{snapshot.error}</div>
                )}
              </div>
            </div>
          )
        })()}

        {/* Agent detail card (click) */}
        {selectedAgentId && !isEditMode && (() => {
          const runtimeAgent = agents.find(a => a.agentId === selectedAgentId)
          const configAgent = configAgentsRef.current.get(selectedAgentId)
          const stats = agentStatsRef.current.get(selectedAgentId) ?? configAgent?.session
          const displayState = runtimeAgent?.state || 'offline'
          const gw = gatewayRef.current

          if (!runtimeAgent && !configAgent) return null

          if (activeOfficeTheme.id === 'hospital-office' && selectedHospitalChatContext) {
            return (
              <div
                className={modalOverlayClass}
                onClick={() => {
                  if (isMobileViewport && performance.now() - selectedAgentOpenedAtRef.current < 280) return
                  setSelectedAgentId(null)
                }}
              >
                <div className={modalPanelClass("w-[42rem] max-w-[94vw]", "max-h-[82%]")} onClick={e => e.stopPropagation()}>
                  <div className="mb-4 flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-cyan-500/30 bg-cyan-500/10 text-2xl">
                        {configAgent?.emoji || runtimeAgent?.emoji || '🤖'}
                      </div>
                      <div className="min-w-0">
                        <div className="truncate text-lg font-semibold text-[var(--text)]">{selectedHospitalChatContext.agentName}</div>
                        <div className="mt-1 text-xs text-cyan-200">{getHospitalRoleLabel(selectedHospitalChatContext.roleType)} · {selectedHospitalChatContext.engineLabel}</div>
                      </div>
                    </div>
                    <button onClick={() => setSelectedAgentId(null)} className="text-[var(--text-muted)] hover:text-[var(--text)] text-lg leading-none">×</button>
                  </div>

                  <div className="mb-4 grid grid-cols-2 gap-2 text-xs md:grid-cols-4">
                    <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3">
                      <div className="text-[var(--text-muted)]">Status</div>
                      <div className="mt-1 font-mono text-emerald-300">{selectedHospitalChatContext.state}</div>
                    </div>
                    <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3">
                      <div className="text-[var(--text-muted)]">Model</div>
                      <div className="mt-1 truncate font-mono text-cyan-200">{selectedHospitalChatContext.model || 'Not configured'}</div>
                    </div>
                    <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3">
                      <div className="text-[var(--text-muted)]">Sessions</div>
                      <div className="mt-1 font-mono text-cyan-200">{formatRuntimeValue(selectedHospitalChatContext.sessionCount)}</div>
                    </div>
                    <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3">
                      <div className="text-[var(--text-muted)]">Tokens</div>
                      <div className="mt-1 font-mono text-cyan-200">{formatRuntimeValue(selectedHospitalChatContext.totalTokens, formatTokens)}</div>
                    </div>
                  </div>

                  <div className="rounded-xl border border-cyan-500/25 bg-cyan-950/15">
                    <div className="flex items-center justify-between border-b border-cyan-500/20 px-4 py-3">
                      <div className="text-sm font-semibold text-cyan-100">Runtime Dialogue</div>
                      <div className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-[10px] uppercase tracking-wide text-cyan-200">Demo dialogue</div>
                    </div>
                    <div className="max-h-72 space-y-3 overflow-y-auto px-4 py-4">
                      {hospitalChatMessages.map((message) => (
                        <div key={message.id} className={`flex ${message.from === 'user' ? 'justify-end' : 'justify-start'}`}>
                          <div className={`max-w-[84%] rounded-2xl px-3 py-2 text-sm leading-relaxed ${
                            message.from === 'user'
                              ? 'bg-[var(--accent)] text-[var(--bg)]'
                              : 'border border-[var(--border)] bg-[var(--bg)] text-[var(--text)]'
                          }`}>
                            {message.text}
                          </div>
                        </div>
                      ))}
                      {hospitalChatTyping && (
                        <div className="flex justify-start">
                          <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--text-muted)]">typing...</div>
                        </div>
                      )}
                    </div>
                    <div className="border-t border-cyan-500/20 px-4 py-3">
                      <div className="mb-2 text-xs text-[var(--text-muted)]">Ask this role</div>
                      <div className="flex flex-wrap gap-2">
                        {selectedHospitalPrompts.map((prompt) => (
                          <button
                            key={prompt.id}
                            type="button"
                            disabled={hospitalChatTyping}
                            onClick={() => askHospitalPresetPrompt(prompt, selectedHospitalChatContext)}
                            className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-1.5 text-xs text-cyan-100 transition hover:border-cyan-300 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {prompt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-1 gap-2 text-xs text-[var(--text-muted)] md:grid-cols-3">
                    <div>Messages: <span className="font-mono text-[var(--text)]">{formatRuntimeValue(selectedHospitalChatContext.messageCount)}</span></div>
                    <div>Response: <span className="font-mono text-[var(--text)]">{formatRuntimeValue(selectedHospitalChatContext.responseMs, formatMs)}</span></div>
                    <div>Last active: <span className="font-mono text-[var(--text)]">{formatHospitalLastActive(selectedHospitalChatContext.lastActive)}</span></div>
                  </div>
                </div>
              </div>
            )
          }

          const cardAgent: AgentCardAgent = {
            id: selectedAgentId,
            name: configAgent?.name || runtimeAgent?.name || selectedAgentId,
            emoji: configAgent?.emoji || runtimeAgent?.emoji || '🤖',
            model: configAgent?.model || '',
            platforms: configAgent?.platforms || [],
            session: stats
              ? {
                  lastActive: stats.lastActive,
                  totalTokens: stats.totalTokens,
                  contextTokens: 0,
                  sessionCount: stats.sessionCount,
                  todayAvgResponseMs: stats.todayAvgResponseMs,
                  messageCount: stats.messageCount,
                  weeklyResponseMs: stats.weeklyResponseMs,
                  weeklyTokens: stats.weeklyTokens,
                }
              : undefined,
          }

          return (
            <div
              className={modalOverlayClass}
              onClick={() => {
                if (isMobileViewport && performance.now() - selectedAgentOpenedAtRef.current < 280) return
                setSelectedAgentId(null)
              }}
            >
              <div className={modalPanelClass("w-[24rem]", "max-h-[78%]")} onClick={e => e.stopPropagation()}>
                <div className="flex justify-end mb-2">
                  <button onClick={() => setSelectedAgentId(null)} className="text-[var(--text-muted)] hover:text-[var(--text)] text-lg leading-none">×</button>
                </div>
                <AgentCard
                  agent={cardAgent}
                  gatewayPort={gw.port}
                  gatewayToken={gw.token}
                  gatewayHost={gw.host}
                  t={t}
                  testResult={cachedModelTestResults?.[selectedAgentId]}
                  platformTestResults={cachedPlatformTestResults || undefined}
                  sessionTestResult={cachedSessionTestResults?.[selectedAgentId]}
                  agentState={displayState}
                  dmSessionResults={cachedDmSessionResults || undefined}
                  providerAccessModeMap={providerAccessModeRef.current}
                />
              </div>
            </div>
          )
        })()}

        {/* Mobile subagent creator tooltip */}
        {subagentCreatorInfo && !isEditMode && isMobileViewport && (() => {
          const tooltipLeft = Math.max(8, Math.min(subagentCreatorInfo.x + 12, (containerRef.current?.clientWidth || 300) - 220))
          const tooltipTop = Math.max(8, subagentCreatorInfo.y + 12)
          return (
            <div
              className="absolute pointer-events-auto z-10 px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--card)]/95 backdrop-blur-sm text-xs shadow-lg"
              style={{ left: tooltipLeft, top: tooltipTop }}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                className="absolute right-1.5 top-1.5 text-[10px] leading-none text-[var(--text-muted)] hover:text-[var(--text)]"
                onClick={() => setSubagentCreatorInfo(null)}
                aria-label={t('common.close')}
                title={t('common.close')}
              >
                ×
              </button>
              <div className="flex items-center gap-1.5 mb-1.5">
                <span>🧑‍🔧</span>
                <span className="font-semibold text-[var(--text)]">{t('pixelOffice.tempWorker.source')}</span>
              </div>
              <div className="space-y-0.5 text-[var(--text-muted)]">
                <div>{subagentCreatorInfo.parentAgentId} {t('pixelOffice.tempWorker.createdBy')}</div>
              </div>
            </div>
          )
        })()}

        {/* Model panel (bookshelf click) */}
        {showModelPanel && !isEditMode && (
          <div
            className={modalOverlayClass}
            onClick={() => {
              if (isMobileViewport && performance.now() - modelPanelOpenedAtRef.current < 280) return
              setShowModelPanel(false)
            }}
          >
            <div className={modalPanelClass("w-80")} onClick={e => e.stopPropagation()}>
              <div className="flex items-center justify-between mb-3">
                <span className="font-semibold text-[var(--text)]">📚 {t('models.title')}</span>
                <button onClick={() => setShowModelPanel(false)} className="text-[var(--text-muted)] hover:text-[var(--text)] text-lg leading-none">×</button>
              </div>
              {providersRef.current.length === 0 ? (
                <div className="text-xs text-[var(--text-muted)]">{t('common.noData')}</div>
              ) : (
                <div className="space-y-3">
                  {providersRef.current.map(provider => (
                    <div key={provider.id} className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2.5">
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-xs font-semibold text-[var(--accent)]">{provider.id}</span>
                        {provider.usedBy.length > 0 && (
                          <div className="flex gap-1">
                            {provider.usedBy.map(a => (
                              <span key={a.id} className="text-sm" title={a.name}>{a.emoji}</span>
                            ))}
                          </div>
                        )}
                      </div>
                      <div className="space-y-1">
                        {provider.models.map(model => (
                          <div key={model.id} className="flex items-center justify-between text-xs">
                            <span className="text-[var(--text)] truncate mr-2">🧠 {model.name || model.id}</span>
                            {model.contextWindow && <span className="text-[var(--text-muted)] whitespace-nowrap">{formatTokens(model.contextWindow)}</span>}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Token ranking panel (whiteboard click) */}
        {showTokenRank && !isEditMode && (() => {
          const ranked = agents
            .map(a => ({ ...a, tokens: agentStatsRef.current.get(a.agentId)?.totalTokens || 0 }))
            .sort((a, b) => b.tokens - a.tokens)
          const maxTokens = ranked[0]?.tokens || 1
          const handleCloseTokenRankOverlay = () => {
            // Prevent the opening tap from immediately closing the modal on mobile.
            if (isMobileViewport && performance.now() - tokenRankOpenedAtRef.current < 280) return
            setShowTokenRank(false)
          }
          return (
            <div className={modalOverlayClass} onClick={handleCloseTokenRankOverlay}>
              <div className={modalPanelClass("w-80", "max-h-[78%]")} onClick={e => e.stopPropagation()}>
                <div className="flex items-center justify-between mb-3">
                  <span className="font-semibold text-[var(--text)]">📊 {t('agent.tokenUsage')}</span>
                  <button onClick={() => setShowTokenRank(false)} className="text-[var(--text-muted)] hover:text-[var(--text)] text-lg leading-none">×</button>
                </div>
                {ranked.length === 0 ? (
                  <div className="text-xs text-[var(--text-muted)]">{t('common.noData')}</div>
                ) : (
                  <div className="space-y-2">
                    {ranked.map((a, i) => (
                      <div key={a.agentId}>
                        <div className="flex items-center justify-between text-xs mb-0.5">
                          <span className="flex items-center gap-1.5">
                            <span className="text-[var(--text-muted)] w-4">{i + 1}.</span>
                            <span>{a.emoji}</span>
                            <span className="text-[var(--text)]">{a.name}</span>
                          </span>
                          <span className="text-[var(--text)] font-mono">{formatTokens(a.tokens)}</span>
                        </div>
                        <div className="w-full h-2 rounded-full bg-[var(--bg)] overflow-hidden">
                          <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${(a.tokens / maxTokens) * 100}%` }} />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )
        })()}

        {/* Activity heatmap panel (clock click) */}
        {showActivityHeatmap && !isEditMode && (() => {
          const agentGrids = activityHeatmapRef.current
          const dayLabels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
          const hourLabels = [0, 3, 6, 9, 12, 15, 18, 21]
          const cellSize = 14
          const gap = 2
          const leftPad = 36
          const topPad = 20
          const colors = ['#161b22', '#0e4429', '#006d32', '#26a641', '#39d353']
          const svgW = leftPad + 24 * (cellSize + gap)
          const svgH = topPad + 7 * (cellSize + gap)
          return (
            <div className={modalOverlayClass} onClick={() => setShowActivityHeatmap(false)}>
              <div className={modalPanelClass("w-fit max-w-[94vw]", "max-h-[85%]")} onClick={e => e.stopPropagation()}>
                <div className="flex items-center justify-between mb-3">
                  <span className="font-semibold text-[var(--text)]">🕐 {t('pixelOffice.heatmap.title')}</span>
                  <button onClick={() => setShowActivityHeatmap(false)} className="text-[var(--text-muted)] hover:text-[var(--text)] text-lg leading-none">×</button>
                </div>
                {!agentGrids ? (
                  <div className="text-xs text-[var(--text-muted)] py-8 text-center">{t('common.loading')}</div>
                ) : agentGrids.length === 0 ? (
                  <div className="text-xs text-[var(--text-muted)] py-8 text-center">{t('common.noData')}</div>
                ) : (
                  <div className="space-y-4">
                    {agentGrids.map(({ agentId, grid }) => {
                      const agent = agents.find(a => a.agentId === agentId)
                      let maxVal = 1
                      for (const row of grid) for (const v of row) if (v > maxVal) maxVal = v
                      return (
                        <div key={agentId}>
                          <div className="flex items-center gap-1.5 mb-1.5">
                            <span>{agent?.emoji || '🤖'}</span>
                            <span className="text-xs font-semibold text-[var(--text)]">{agent?.name || agentId}</span>
                          </div>
                          <div className="overflow-x-auto">
                            <svg width={svgW} height={svgH} className="block min-w-max">
                              {hourLabels.map(h => (
                                <text key={h} x={leftPad + h * (cellSize + gap) + cellSize / 2} y={topPad - 6} textAnchor="middle" fontSize={9} fill="var(--text-muted)">{h}</text>
                              ))}
                              {dayLabels.map((label, d) => (
                                <text key={d} x={leftPad - 4} y={topPad + d * (cellSize + gap) + cellSize / 2 + 3} textAnchor="end" fontSize={9} fill="var(--text-muted)">{label}</text>
                              ))}
                              {grid.map((row, d) => row.map((v, h) => {
                                const level = v === 0 ? 0 : Math.min(4, Math.ceil((v / maxVal) * 4))
                                return (
                                  <rect key={`${d}-${h}`} x={leftPad + h * (cellSize + gap)} y={topPad + d * (cellSize + gap)}
                                    width={cellSize} height={cellSize} rx={2} fill={colors[level]} opacity={0.9}>
                                    <title>{`${dayLabels[d]} ${h}:00 — ${v} ${t('pixelOffice.heatmap.messages')}`}</title>
                                  </rect>
                                )
                              }))}
                            </svg>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>
          )
        })()}

        {/* Phone panel — version info */}
        {showPhonePanel && !isEditMode && (() => {
          const info = versionInfo
          return (
            <div className={modalOverlayClass} onClick={() => setShowPhonePanel(false)}>
              <div className={modalPanelClass("w-80")} onClick={e => e.stopPropagation()}>
                <div className="flex items-center justify-between mb-3">
                  <span className="font-semibold text-[var(--text)]">📱 Runtime Latest</span>
                  <button onClick={() => setShowPhonePanel(false)} className="text-[var(--text-muted)] hover:text-[var(--text)] text-lg leading-none">×</button>
                </div>
                {!info && versionLoading ? (
                  <div className="text-xs text-[var(--text-muted)] py-8 text-center">{t('common.loading')}</div>
                ) : !info && versionLoadFailed ? (
                  <div className="text-xs text-[var(--text-muted)] py-8 text-center">{t('common.loadError')}</div>
                ) : !info ? (
                  <div className="text-xs text-[var(--text-muted)] py-8 text-center">{t('common.noData')}</div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-bold text-[var(--accent)]">{info.name}</span>
                      <span className="text-xs text-[var(--text-muted)]">{new Date(info.publishedAt).toLocaleDateString()}</span>
                    </div>
                    <div className="text-xs text-[var(--text)] whitespace-pre-wrap leading-relaxed max-h-60 overflow-y-auto">{info.body}</div>
                    <a href={info.htmlUrl} target="_blank" rel="noopener noreferrer"
                      className="block text-center text-xs text-[var(--accent)] hover:underline">
                      View on GitHub →
                    </a>
                  </div>
                )}
              </div>
            </div>
          )
        })()}

        {/* Idle rank panel (sofa click) */}
        {showIdleRank && !isEditMode && (() => {
          const rankData = idleRankRef.current
          const ranked = rankData
            ? [...rankData].sort((a, b) => b.idlePercent - a.idlePercent).map(r => {
                const agent = agents.find(a => a.agentId === r.agentId)
                return { ...r, emoji: agent?.emoji || '🤖', name: agent?.name || r.agentId }
              })
            : null
          return (
            <div className={modalOverlayClass} onClick={() => setShowIdleRank(false)}>
              <div className={modalPanelClass("w-80")} onClick={e => e.stopPropagation()}>
                <div className="flex items-center justify-between mb-3">
                  <span className="font-semibold text-[var(--text)]">🛋️ {t('pixelOffice.idleRank.title')}</span>
                  <button onClick={() => setShowIdleRank(false)} className="text-[var(--text-muted)] hover:text-[var(--text)] text-lg leading-none">×</button>
                </div>
                {!ranked || ranked.length === 0 ? (
                  <div className="text-xs text-[var(--text-muted)] py-8 text-center">{t('common.noData')}</div>
                ) : (
                  <div className="space-y-2.5">
                    {ranked.map((a, i) => {
                      const barColor = a.idlePercent >= 60 ? '#4ade80' : a.idlePercent >= 30 ? '#f59e0b' : '#f87171'
                      const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `${i + 1}.`
                      return (
                        <div key={a.agentId}>
                          <div className="flex items-center justify-between text-xs mb-0.5">
                            <span className="flex items-center gap-1.5">
                              <span className="w-5 text-center">{medal}</span>
                              <span>{a.emoji}</span>
                              <span className="text-[var(--text)]">{a.name}</span>
                            </span>
                            <span className="font-mono font-semibold" style={{ color: barColor }}>{a.idlePercent}%</span>
                          </div>
                          <div className="w-full h-2 rounded-full bg-[var(--bg)] overflow-hidden">
                            <div className="h-full rounded-full transition-all" style={{ width: `${a.idlePercent}%`, backgroundColor: barColor }} />
                          </div>
                          <div className="flex gap-3 text-[10px] text-[var(--text-muted)] mt-0.5">
                            <span>{t('pixelOffice.idleRank.online')} {a.onlineMinutes}m</span>
                            <span>{t('pixelOffice.idleRank.active')} {a.activeMinutes}m</span>
                            <span>{t('pixelOffice.idleRank.idle')} {a.idleMinutes}m</span>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>
          )
        })()}

        {/* Bulletin task board */}
        {showBulletinTasks && !isEditMode && (() => {
          const taskAgents = agents.filter(a => a.state === 'working' || a.state === 'waiting')
          const subTasks = agents.flatMap(a => (a.subagents || []).map(sub => ({
            owner: a.name || a.agentId,
            label: sub.label || sub.toolId,
            toolId: sub.toolId,
          })))
          return (
            <div className={modalOverlayClass} onClick={() => setShowBulletinTasks(false)}>
              <div className={modalPanelClass("w-[26rem]", "max-h-[78%]")} onClick={e => e.stopPropagation()}>
                <div className="flex items-center justify-between mb-3">
                  <span className="font-semibold text-[var(--text)]">📋 公告板 · 任务</span>
                  <button onClick={() => setShowBulletinTasks(false)} className="text-[var(--text-muted)] hover:text-[var(--text)] text-lg leading-none">×</button>
                </div>
                <div className="space-y-3 text-xs">
                  <div className="grid grid-cols-3 gap-2">
                    <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2">
                      <div className="text-[var(--text-muted)]">进行中</div>
                      <div className="mt-1 text-lg font-bold text-green-300">{agents.filter(a => a.state === 'working').length}</div>
                    </div>
                    <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2">
                      <div className="text-[var(--text-muted)]">等待中</div>
                      <div className="mt-1 text-lg font-bold text-yellow-300">{agents.filter(a => a.state === 'waiting').length}</div>
                    </div>
                    <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2">
                      <div className="text-[var(--text-muted)]">子任务</div>
                      <div className="mt-1 text-lg font-bold text-cyan-300">{subTasks.length}</div>
                    </div>
                  </div>
                  <div className="space-y-2">
                    <div className="font-semibold text-[var(--text)]">当前任务</div>
                    {taskAgents.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-[var(--border)] p-4 text-center text-[var(--text-muted)]">暂无进行中任务</div>
                    ) : (
                      taskAgents.map(a => (
                        <div key={a.agentId} className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[var(--text)]">{a.emoji} {a.name || a.agentId}</span>
                            <span className={a.state === 'working' ? 'text-green-300' : 'text-yellow-300'}>{a.state === 'working' ? '处理中' : '等待中'}</span>
                          </div>
                          <div className="mt-1 font-mono text-[11px] text-[var(--text-muted)]">{a.currentTool || a.toolStatus || 'task accepted'}</div>
                        </div>
                      ))
                    )}
                  </div>
                  {subTasks.length > 0 && (
                    <div className="space-y-2">
                      <div className="font-semibold text-[var(--text)]">子任务流</div>
                      {subTasks.slice(0, 6).map((sub, idx) => (
                        <div key={`${sub.owner}-${sub.toolId}-${idx}`} className="flex items-center justify-between rounded-md bg-[var(--bg)] px-2 py-1.5 text-[var(--text-muted)]">
                          <span>{sub.owner}</span>
                          <span className="font-mono text-cyan-300">{sub.label}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )
        })()}

        {/* Reception desk intake panel */}
        {showReceptionDesk && !isEditMode && (() => {
          const incoming = agents.filter(a => a.state === 'waiting')
          const active = agents.filter(a => a.state === 'working')
          const online = agents.filter(a => a.state !== 'offline')
          return (
            <div className={modalOverlayClass} onClick={() => setShowReceptionDesk(false)}>
              <div className={modalPanelClass("w-80")} onClick={e => e.stopPropagation()}>
                <div className="flex items-center justify-between mb-3">
                  <span className="font-semibold text-[var(--text)]">💁 接待台 · 任务入口</span>
                  <button onClick={() => setShowReceptionDesk(false)} className="text-[var(--text-muted)] hover:text-[var(--text)] text-lg leading-none">×</button>
                </div>
                <div className="space-y-3 text-xs">
                  <div className={`rounded-lg border p-3 ${incoming.length > 0 ? 'border-yellow-400/40 bg-yellow-500/10' : 'border-green-400/30 bg-green-500/10'}`}>
                    <div className="text-sm font-semibold text-[var(--text)]">{incoming.length > 0 ? '有新任务等待接入' : '暂无新任务进入'}</div>
                    <div className="mt-1 text-[var(--text-muted)]">在线单位 {online.length} · 工作中 {active.length} · 等待 {incoming.length}</div>
                  </div>
                  <div className="space-y-2">
                    <div className="font-semibold text-[var(--text)]">接入队列</div>
                    {incoming.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-[var(--border)] p-4 text-center text-[var(--text-muted)]">队列为空</div>
                    ) : (
                      incoming.map(a => (
                        <div key={a.agentId} className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-[var(--text)]">{a.emoji} {a.name || a.agentId}</span>
                            <span className="text-yellow-300">待接入</span>
                          </div>
                          <div className="mt-1 font-mono text-[11px] text-[var(--text-muted)]">{a.currentTool || a.toolStatus || 'waiting for assignment'}</div>
                        </div>
                      ))
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <div className="font-semibold text-[var(--text)]">当前值守</div>
                    {online.slice(0, 6).map(a => (
                      <div key={a.agentId} className="flex items-center justify-between rounded-md bg-[var(--bg)] px-2 py-1.5">
                        <span>{a.emoji} {a.name || a.agentId}</span>
                        <span className={a.state === 'working' ? 'text-green-300' : a.state === 'waiting' ? 'text-yellow-300' : 'text-[var(--text-muted)]'}>
                          {a.state === 'working' ? '工作中' : a.state === 'waiting' ? '等待' : '待命'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )
        })()}

        {/* Fullscreen photograph viewer */}
        {activeOfficeTheme.enablePhotographViewer !== false && fullscreenPhoto && photographRef.current && (
          <div
            className="absolute inset-0 z-30 flex items-center justify-center bg-black/80 cursor-pointer"
            onClick={() => {
              if (isMobileViewport && performance.now() - fullscreenPhotoOpenedAtRef.current < 280) return
              setFullscreenPhoto(false)
            }}
          >
            <img src={photographRef.current.src} alt="photograph" className="max-w-[90%] max-h-[90%] object-contain rounded-lg shadow-2xl" />
            <button onClick={() => setFullscreenPhoto(false)} className="absolute top-4 right-4 text-white/70 hover:text-white text-2xl leading-none">×</button>
          </div>
        )}

        {showImagingReview && (
          <div className={modalOverlayClass} onClick={() => setShowImagingReview(false)}>
            <div className={modalPanelClass("w-[72rem] max-w-[94vw]", "max-h-[88%]")} onClick={e => e.stopPropagation()}>
              <div className="mb-3 flex items-center justify-between gap-3">
                <div>
                  <div className="text-lg font-semibold text-cyan-200">CT Workstation</div>
                  <div className="text-xs text-[var(--text-muted)]">Imaging Review · {getPixelOfficeEngineLabel(engineId)}</div>
                </div>
                <button onClick={() => setShowImagingReview(false)} className="text-[var(--text-muted)] hover:text-[var(--text)] text-lg leading-none">×</button>
              </div>
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_17rem]">
                <div className="overflow-hidden rounded-lg border border-cyan-500/30 bg-black">
                  <img src="/assets/pixel-office/generated/hospital-ct-workstation.png" alt="CT Workstation" className="block h-auto w-full object-contain" />
                </div>
                <aside className="space-y-3 rounded-lg border border-cyan-500/25 bg-cyan-950/20 p-4">
                  <div>
                    <div className="text-xs uppercase tracking-wide text-cyan-300/80">Review Station</div>
                    <div className="mt-1 font-semibold text-[var(--text)]">Hospital CT Viewer</div>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded border border-[var(--border)] bg-[var(--bg)] p-2">
                      <div className="text-[var(--text-muted)]">Engine</div>
                      <div className="mt-1 font-mono text-cyan-200">{getPixelOfficeEngineLabel(engineId)}</div>
                    </div>
                    <div className="rounded border border-[var(--border)] bg-[var(--bg)] p-2">
                      <div className="text-[var(--text-muted)]">Agents</div>
                      <div className="mt-1 font-mono text-cyan-200">{agents.length}</div>
                    </div>
                    <div className="rounded border border-[var(--border)] bg-[var(--bg)] p-2">
                      <div className="text-[var(--text-muted)]">Review</div>
                      <div className="mt-1 font-mono text-emerald-300">In Progress</div>
                    </div>
                    <div className="rounded border border-[var(--border)] bg-[var(--bg)] p-2">
                      <div className="text-[var(--text-muted)]">Quality</div>
                      <div className="mt-1 font-mono text-emerald-300">OK</div>
                    </div>
                  </div>
                  <div className="rounded border border-cyan-500/20 bg-black/25 p-3 text-xs text-[var(--text-muted)]">
                    <div className="mb-2 font-semibold text-cyan-100">Review Summary</div>
                    <div className="space-y-1">
                      <div className="flex justify-between gap-3">
                        <span>Series loaded</span>
                        <span className="font-mono text-[var(--text)]">5</span>
                      </div>
                      <div className="flex justify-between gap-3">
                        <span>Primary view</span>
                        <span className="font-mono text-[var(--text)]">Chest axial</span>
                      </div>
                      <div className="flex justify-between gap-3">
                        <span>Review progress</span>
                        <span className="font-mono text-emerald-300">57%</span>
                      </div>
                      <div className="flex justify-between gap-3">
                        <span>Runtime agents</span>
                        <span className="font-mono text-cyan-200">{agents.filter(agent => agent.state !== 'offline').length} online</span>
                      </div>
                    </div>
                  </div>
                </aside>
              </div>
            </div>
          </div>
        )}

        {/* Editor overlays */}
        {isEditMode && (
          <>
            <EditActionBar
              isDirty={editor.isDirty}
              canUndo={editor.undoStack.length > 0}
              canRedo={editor.redoStack.length > 0}
              onUndo={handleUndo} onRedo={handleRedo}
              onSave={handleSave} onReset={handleReset} />
            <EditorToolbar
              activeTool={editor.activeTool}
              selectedTileType={editor.selectedTileType}
              selectedFurnitureType={editor.selectedFurnitureType}
              selectedFurnitureUid={editor.selectedFurnitureUid}
              selectedFurnitureColor={selectedItem?.color ?? null}
              floorColor={editor.floorColor}
              wallColor={editor.wallColor}
              onToolChange={handleToolChange}
              onTileTypeChange={handleTileTypeChange}
              onFloorColorChange={handleFloorColorChange}
              onWallColorChange={handleWallColorChange}
              onSelectedFurnitureColorChange={handleSelectedFurnitureColorChange}
              onFurnitureTypeChange={handleFurnitureTypeChange}
              onDeleteFurniture={() => {
                const office = officeRef.current
                const editor = editorRef.current
                if (!office || !editor.selectedFurnitureUid) return
                applyEdit(removeFurniture(office.layout, editor.selectedFurnitureUid))
                editor.clearSelection()
                forceEditorUpdate()
              }} />
          </>
        )}
      </div>
    </div>
  )
}
