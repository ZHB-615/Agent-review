import fs from "fs";
import path from "path";
import { OPENCLAW_CONFIG_PATH, OPENCLAW_HOME } from "../openclaw-paths";
import { readJsonFileSync } from "../json";
import { buildDisplayId, type DayStat, type EngineAdapter, type EngineCapability, type EngineDescriptor, type EngineHealth, type RuntimeAgent, type RuntimeProvider, type RuntimeSession } from "./types";

const OPENCLAW_CAPABILITIES: EngineCapability[] = ["config", "models", "sessions", "stats", "health", "test", "logs", "workspace", "tasks", "alerts", "recovery", "pixelOffice"];

export class OpenClawEngineAdapter implements EngineAdapter {
  id = "openclaw" as const;
  label = "OpenClaw";
  capabilities = OPENCLAW_CAPABILITIES;

  async describe(): Promise<EngineDescriptor> {
    const available = pathExists(OPENCLAW_CONFIG_PATH) || pathExists(path.join(OPENCLAW_HOME, "agents"));
    return {
      id: this.id,
      label: this.label,
      available,
      home: OPENCLAW_HOME,
      ...(!available && { warning: "OpenClaw config not found" }),
      capabilities: this.capabilities,
    };
  }

  async getAgents(): Promise<RuntimeAgent[]> {
    const config = readOpenClawConfig();
    const defaultModel = normalizeModelRef(config.agents?.defaults?.model, "unknown");
    const agents = readOpenClawAgentList(config);
    return agents.map((agent: any) => {
      const agentId = String(agent.id || "main");
      return {
        engineId: this.id,
        agentId,
        displayId: buildDisplayId(this.id, agentId),
        id: agentId,
        name: agent.name || agentId,
        emoji: agent.identity?.emoji || "🤖",
        model: normalizeModelRef(agent.model, defaultModel),
        description: normalizeDescription(agent),
        tools: normalizeStringList(agent.tools || agent.toolIds || agent.capabilities?.tools),
        capabilities: normalizeStringList(agent.capabilities || agent.skills || agent.features),
        platforms: [],
      } as RuntimeAgent & { id: string };
    });
  }

  async getProviders(): Promise<RuntimeProvider[]> {
    const config = readOpenClawConfig();
    return Object.entries(config.models?.providers || {}).map(([id, provider]: [string, any]) => ({
      engineId: this.id,
      id,
      api: provider?.api,
      accessMode: "api_key",
      models: (provider?.models || []).map((model: any) => ({
        id: model.id,
        name: model.name || model.id,
        contextWindow: model.contextWindow,
        maxTokens: model.maxTokens,
        reasoning: model.reasoning,
        input: model.input,
      })),
      usedBy: [],
    }));
  }

  async getSessions(agentId: string): Promise<RuntimeSession[]> {
    const sessionsPath = path.join(OPENCLAW_HOME, "agents", agentId, "sessions", "sessions.json");
    let sessions: Record<string, any> = {};
    try {
      sessions = readJsonFileSync<Record<string, any>>(sessionsPath);
    } catch {
      return [];
    }

    return Object.entries(sessions).map(([key, val]) => ({
      engineId: this.id,
      key,
      ...classifyOpenClawSessionKey(key),
      sessionId: val.sessionId || null,
      updatedAt: val.updatedAt || 0,
      totalTokens: val.totalTokens || 0,
      contextTokens: val.contextTokens || 0,
      systemSent: val.systemSent || false,
    })).sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async getStats(agentId: string): Promise<{ daily: DayStat[]; weekly: DayStat[]; monthly: DayStat[] }> {
    const daily = parseOpenClawDailyStats(agentId);
    return { daily, ...aggregateWeeklyMonthly(daily) };
  }

  async getHealth(): Promise<EngineHealth> {
    const descriptor = await this.describe();
    return {
      engineId: this.id,
      ok: descriptor.available,
      status: descriptor.available ? "healthy" : "warning",
      detail: descriptor.available ? OPENCLAW_HOME : "OpenClaw home not found",
    };
  }
}

function pathExists(target: string): boolean {
  try {
    fs.accessSync(target);
    return true;
  } catch {
    return false;
  }
}

function readOpenClawConfig(): any {
  try {
    return readJsonFileSync<any>(OPENCLAW_CONFIG_PATH);
  } catch {
    return {};
  }
}

function readOpenClawAgentList(config: any): any[] {
  if (Array.isArray(config.agents?.list) && config.agents.list.length > 0) return config.agents.list;
  const agentsDir = path.join(OPENCLAW_HOME, "agents");
  try {
    return fs.readdirSync(agentsDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
      .map((entry) => ({ id: entry.name }));
  } catch {
    return [{ id: "main" }];
  }
}

function normalizeModelRef(value: any, fallback: string): string {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (value && typeof value === "object") {
    if (typeof value.primary === "string" && value.primary.trim()) return value.primary.trim();
    if (typeof value.default === "string" && value.default.trim()) return value.default.trim();
  }
  return fallback || "unknown";
}

function normalizeDescription(agent: any): string | undefined {
  for (const value of [agent.description, agent.prompt, agent.instructions, agent.identity?.description]) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return undefined;
}

function normalizeStringList(value: any): string[] | undefined {
  const raw = Array.isArray(value)
    ? value
    : value && typeof value === "object"
      ? Object.keys(value).filter((key) => Boolean(value[key]))
      : typeof value === "string"
        ? value.split(/[,;\n]/)
        : [];
  const normalized = raw
    .map((item: any) => typeof item === "string" ? item.trim() : String(item?.id || item?.name || "").trim())
    .filter((item: string) => item.length > 0);
  return normalized.length > 0 ? Array.from(new Set(normalized)) : undefined;
}

function classifyOpenClawSessionKey(key: string): { type: string; target: string } {
  const patterns: Array<[string, string]> = [
    [":feishu:direct:", "feishu-dm"],
    [":feishu:group:", "feishu-group"],
    [":discord:direct:", "discord-dm"],
    [":discord:channel:", "discord-channel"],
    [":telegram:direct:", "telegram-dm"],
    [":telegram:group:", "telegram-group"],
    [":whatsapp:direct:", "whatsapp-dm"],
    [":whatsapp:group:", "whatsapp-group"],
    [":cron:", "cron"],
  ];
  if (key.endsWith(":main")) return { type: "main", target: "" };
  for (const [needle, type] of patterns) {
    if (key.includes(needle)) return { type, target: key.split(needle)[1] || "" };
  }
  return { type: "unknown", target: "" };
}

function parseOpenClawDailyStats(agentId: string): DayStat[] {
  const sessionsDir = path.join(OPENCLAW_HOME, "agents", agentId, "sessions");
  const dayMap: Record<string, DayStat> = {};
  let files: string[] = [];
  try {
    files = fs.readdirSync(sessionsDir).filter((file) => file.endsWith(".jsonl") && !file.includes(".deleted."));
  } catch {
    return [];
  }

  for (const file of files) {
    let content = "";
    try {
      content = fs.readFileSync(path.join(sessionsDir, file), "utf-8");
    } catch {
      continue;
    }
    for (const line of content.trim().split("\n")) {
      let entry: any;
      try { entry = JSON.parse(line); } catch { continue; }
      if (entry.type !== "message" || !entry.timestamp || entry.message?.role !== "assistant") continue;
      const date = entry.timestamp.slice(0, 10);
      if (!dayMap[date]) dayMap[date] = { date, inputTokens: 0, outputTokens: 0, totalTokens: 0, messageCount: 0, avgResponseMs: 0 };
      const usage = entry.message.usage || {};
      dayMap[date].inputTokens += usage.input || 0;
      dayMap[date].outputTokens += usage.output || 0;
      dayMap[date].totalTokens += usage.totalTokens || (usage.input || 0) + (usage.output || 0);
      dayMap[date].messageCount += 1;
    }
  }

  return Object.values(dayMap).sort((a, b) => a.date.localeCompare(b.date));
}

function aggregateWeeklyMonthly(daily: DayStat[]): { weekly: DayStat[]; monthly: DayStat[] } {
  const weekMap: Record<string, DayStat> = {};
  const monthMap: Record<string, DayStat> = {};
  for (const dayStat of daily) {
    const dt = new Date(`${dayStat.date}T00:00:00Z`);
    const day = dt.getUTCDay();
    const mondayOffset = day === 0 ? -6 : 1 - day;
    const monday = new Date(dt.getTime() + mondayOffset * 86400000);
    addDayStat(weekMap, monday.toISOString().slice(0, 10), dayStat);
    addDayStat(monthMap, dayStat.date.slice(0, 7), dayStat);
  }
  return {
    weekly: Object.values(weekMap).sort((a, b) => a.date.localeCompare(b.date)),
    monthly: Object.values(monthMap).sort((a, b) => a.date.localeCompare(b.date)),
  };
}

function addDayStat(map: Record<string, DayStat>, key: string, source: DayStat): void {
  if (!map[key]) map[key] = { date: key, inputTokens: 0, outputTokens: 0, totalTokens: 0, messageCount: 0, avgResponseMs: 0 };
  map[key].inputTokens += source.inputTokens;
  map[key].outputTokens += source.outputTokens;
  map[key].totalTokens += source.totalTokens;
  map[key].messageCount += source.messageCount;
}
