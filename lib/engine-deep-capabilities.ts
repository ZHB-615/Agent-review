import type { EngineAdapter, EngineId } from "@/lib/engines";

export type EngineAgentState = "working" | "online" | "idle" | "offline";

export interface EngineTestResult {
  agentId: string;
  engineId: EngineId;
  ok: boolean;
  reply?: string;
  text?: string;
  error?: string;
  elapsed: number;
  status?: string;
  mode?: string;
  source: string;
}

export interface EngineAgentStatus {
  agentId: string;
  engineId: EngineId;
  state: EngineAgentState;
  lastActive: number | null;
}

export async function buildEngineModelTestResults(adapter: EngineAdapter): Promise<EngineTestResult[]> {
  const agents = await adapter.getAgents();
  return Promise.all(agents.map(async (agent) => {
    const result = adapter.testSession
      ? await adapter.testSession(agent.agentId)
      : { status: "unsupported" as const, elapsed: 0, error: "Engine does not expose a model/session test" };
    return {
      agentId: agent.displayId,
      engineId: adapter.id,
      ok: result.status === "ok",
      text: result.reply,
      reply: result.reply,
      error: result.error,
      elapsed: result.elapsed,
      status: result.status,
      mode: "engine-health",
      source: `${adapter.id}_engine_test`,
    };
  }));
}

export async function buildEngineSessionTestResults(adapter: EngineAdapter): Promise<EngineTestResult[]> {
  const agents = await adapter.getAgents();
  return Promise.all(agents.map(async (agent) => {
    const latestSession = (await adapter.getSessions(agent.agentId))[0];
    const result = adapter.testSession
      ? await adapter.testSession(agent.agentId, latestSession?.key)
      : { status: "unsupported" as const, elapsed: 0, error: "Engine does not expose a session test" };
    return {
      agentId: agent.displayId,
      engineId: adapter.id,
      ok: result.status === "ok",
      reply: result.reply,
      text: result.reply,
      error: result.error,
      elapsed: result.elapsed,
      status: result.status,
      source: `${adapter.id}_session_test`,
    };
  }));
}

export async function buildEngineStatusList(adapter: EngineAdapter): Promise<EngineAgentStatus[]> {
  const agents = await adapter.getAgents();
  const now = Date.now();
  return agents.map((agent) => {
    const lastActive = agent.session?.lastActive || null;
    return {
      agentId: agent.displayId,
      engineId: adapter.id,
      state: stateFromLastActive(now, lastActive),
      lastActive,
    };
  });
}

function stateFromLastActive(now: number, lastActive: number | null): EngineAgentState {
  if (!lastActive) return "offline";
  const diff = now - lastActive;
  if (diff < 3 * 60 * 1000) return "working";
  if (diff < 10 * 60 * 1000) return "online";
  if (diff < 24 * 60 * 60 * 1000) return "idle";
  return "offline";
}
