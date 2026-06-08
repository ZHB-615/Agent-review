import type { DayStat, EngineId, RuntimeAgent, RuntimeSession } from "@/lib/engines";

export type PixelOfficeAgentState = "idle" | "working" | "waiting" | "offline";

export interface PixelOfficeAgentActivity {
  agentId: string;
  name: string;
  emoji: string;
  state: PixelOfficeAgentState;
  currentTool?: string;
  toolStatus?: string;
  description?: string;
  tools?: string[];
  capabilities?: string[];
  lastActive: number;
}

export interface PixelOfficeIdleRankEntry {
  agentId: string;
  onlineMinutes: number;
  activeMinutes: number;
  idleMinutes: number;
  idlePercent: number;
}

const WORKING_WINDOW_MS = 2 * 60 * 1000;
const OFFLINE_WINDOW_MS = 10 * 60 * 1000;

export function buildRuntimeOfficeActivities(engineId: EngineId, agents: RuntimeAgent[]): PixelOfficeAgentActivity[] {
  const now = Date.now();
  const deduped = new Map<string, RuntimeAgent>()
  for (const agent of agents) {
    const key = `${engineId}:${String(agent.agentId || '').trim().toLowerCase()}`
    const existing = deduped.get(key)
    const currentLastActive = agent.session?.lastActive || 0
    const existingLastActive = existing?.session?.lastActive || 0
    if (!existing || currentLastActive >= existingLastActive) {
      deduped.set(key, agent)
    }
  }
  return Array.from(deduped.values()).map((agent) => {
    const lastActive = agent.session?.lastActive || 0;
    const state = stateFromLastActive(now, lastActive);
    const normalizedAgentId = String(agent.agentId || '').trim().toLowerCase()
    return {
      agentId: `${engineId}:${normalizedAgentId}`,
      name: agent.name || agent.agentId,
      emoji: agent.emoji || (engineId === "hermes" ? "⚕" : "🤖"),
      state,
      lastActive,
      currentTool: state === "working" ? `${engineId} session active` : undefined,
      toolStatus: sessionStatusText(engineId, agent.session?.sessionCount || 0, agent.session?.messageCount || 0),
      description: agent.description,
      tools: agent.tools,
      capabilities: agent.capabilities,
    };
  });
}

export function buildRuntimeHeatmap(agentId: string, sessions: RuntimeSession[]): { agentId: string; grid: number[][] } {
  const grid: number[][] = Array.from({ length: 7 }, () => new Array(24).fill(0));
  for (const session of sessions) {
    if (!session.updatedAt) continue;
    const dt = new Date(new Date(session.updatedAt).toLocaleString("en-US", { timeZone: "Asia/Shanghai" }));
    const hour = dt.getHours();
    const jsDay = dt.getDay();
    const dayOfWeek = jsDay === 0 ? 6 : jsDay - 1;
    grid[dayOfWeek][hour] += Math.max(1, Number((session as any).messageCount) || 1);
  }
  return { agentId, grid };
}

export function buildRuntimeIdleRankEntry(agentId: string, daily: DayStat[]): PixelOfficeIdleRankEntry | null {
  const messageCount = daily.reduce((sum, day) => sum + (day.messageCount || 0), 0);
  if (messageCount <= 0) return null;

  const activeMinutes = Math.max(1, Math.round(messageCount * 0.8));
  const onlineMinutes = Math.max(activeMinutes, daily.length * 24 * 60);
  const idleMinutes = Math.max(0, onlineMinutes - activeMinutes);
  const idlePercent = onlineMinutes > 0 ? Math.round((idleMinutes / onlineMinutes) * 100) : 0;
  return { agentId, onlineMinutes, activeMinutes, idleMinutes, idlePercent };
}

function stateFromLastActive(now: number, lastActive: number): PixelOfficeAgentState {
  if (!lastActive || now - lastActive > OFFLINE_WINDOW_MS) return "offline";
  if (now - lastActive <= WORKING_WINDOW_MS) return "working";
  return "idle";
}

function sessionStatusText(engineId: EngineId, sessionCount: number, messageCount: number): string {
  if (sessionCount <= 0) return `${engineId} sessions not found`;
  return `${sessionCount} sessions / ${messageCount} messages`;
}
