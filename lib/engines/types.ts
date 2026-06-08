export type EngineId = "openclaw" | "hermes";

export type EngineCapability =
  | "config"
  | "models"
  | "sessions"
  | "stats"
  | "health"
  | "test"
  | "logs"
  | "workspace"
  | "tasks"
  | "alerts"
  | "recovery"
  | "pixelOffice";

export interface EngineDescriptor {
  id: EngineId;
  label: string;
  available: boolean;
  home?: string;
  warning?: string;
  capabilities: EngineCapability[];
}

export interface RuntimeAgent {
  engineId: EngineId;
  agentId: string;
  displayId: string;
  name: string;
  emoji: string;
  model: string;
  description?: string;
  tools?: string[];
  capabilities?: string[];
  platforms?: Array<{ name: string; accountId?: string; appId?: string; botOpenId?: string; botUserId?: string }>;
  session?: RuntimeSessionStatus;
}

export interface RuntimeProvider {
  engineId: EngineId;
  id: string;
  api?: string;
  accessMode?: string;
  models: Array<{
    id: string;
    name: string;
    contextWindow?: number;
    maxTokens?: number;
    reasoning?: unknown;
    input?: unknown;
  }>;
  usedBy?: Array<{ id: string; emoji: string; name: string; engineId?: EngineId; displayId?: string }>;
}

export interface RuntimeSessionStatus {
  lastActive: number | null;
  totalTokens: number;
  contextTokens: number;
  sessionCount: number;
  todayAvgResponseMs?: number;
  messageCount?: number;
  weeklyResponseMs?: number[];
  weeklyTokens?: number[];
}

export interface RuntimeSession {
  key: string;
  type: string;
  target: string;
  sessionId: string | null;
  updatedAt: number;
  totalTokens: number;
  contextTokens: number;
  systemSent: boolean;
  engineId: EngineId;
}

export interface DayStat {
  date: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  messageCount: number;
  avgResponseMs: number;
}

export interface EngineHealth {
  engineId: EngineId;
  ok: boolean;
  status: "healthy" | "warning" | "critical" | "unsupported";
  detail: string;
  responseMs?: number;
  version?: string;
}

export interface EngineAdapter {
  id: EngineId;
  label: string;
  capabilities: EngineCapability[];
  describe(): Promise<EngineDescriptor>;
  getAgents(): Promise<RuntimeAgent[]>;
  getProviders(): Promise<RuntimeProvider[]>;
  getSessions(agentId: string): Promise<RuntimeSession[]>;
  getStats(agentId: string): Promise<{ daily: DayStat[]; weekly: DayStat[]; monthly: DayStat[] }>;
  getHealth(): Promise<EngineHealth>;
  testSession?(agentId: string, sessionKey?: string): Promise<{ status: "ok" | "error" | "unsupported"; elapsed: number; reply?: string; error?: string }>;
}

export function buildDisplayId(engineId: EngineId, agentId: string): string {
  return `${engineId}:${agentId}`;
}

export function normalizeEngineId(value: unknown): EngineId {
  return value === "hermes" ? "hermes" : "openclaw";
}
