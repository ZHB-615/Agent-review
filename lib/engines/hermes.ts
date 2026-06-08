import fs from "fs";
import os from "os";
import path from "path";
import { buildWslInvocation, runCommand, type CommandResult } from "./command";
import { buildDisplayId, type DayStat, type EngineAdapter, type EngineCapability, type EngineDescriptor, type EngineHealth, type RuntimeAgent, type RuntimeProvider, type RuntimeSession } from "./types";

type CommandRunner = (command: string, args: string[], timeoutMs?: number) => Promise<CommandResult>;

interface HermesOptions {
  enabled?: boolean;
  home?: string;
  bin?: string;
  wslDistro?: string;
  commandRunner?: CommandRunner;
}

interface HermesConfigSummary {
  providerId: string;
  modelId: string;
  baseUrl?: string;
  agents: string[];
  models: Array<{ id: string; name: string; contextWindow?: number; maxTokens?: number }>;
}

interface HermesSessionFile {
  session_id?: string;
  model?: string;
  platform?: string;
  session_start?: string;
  last_updated?: string;
  message_count?: number;
  messages?: Array<{ role?: string; content?: unknown; usage?: any; timestamp?: string }>;
}

const HERMES_CAPABILITIES: EngineCapability[] = ["config", "models", "sessions", "stats", "health", "test", "logs", "workspace"];

export class HermesEngineAdapter implements EngineAdapter {
  id = "hermes" as const;
  label = "Hermes";
  capabilities = HERMES_CAPABILITIES;

  private readonly enabled: boolean;
  private readonly home: string;
  private readonly bin: string;
  private readonly wslDistro?: string;
  private readonly commandRunner: CommandRunner;

  constructor(options: HermesOptions = {}) {
    this.enabled = options.enabled ?? process.env.ENABLE_HERMES !== "0";
    this.wslDistro = options.wslDistro || process.env.HERMES_WSL_DISTRO || undefined;
    const rawHome = options.home || process.env.HERMES_HOME || path.join(os.homedir(), ".hermes");
    this.home = this.wslDistro ? toPosixPath(rawHome) : rawHome;
    this.bin = options.bin || process.env.HERMES_BIN || "hermes";
    this.commandRunner = options.commandRunner || runCommand;
  }

  async describe(): Promise<EngineDescriptor> {
    if (!this.enabled) {
      return { id: this.id, label: this.label, available: false, home: this.home, warning: "Hermes disabled", capabilities: this.capabilities };
    }

    if (!this.wslDistro && !pathExists(this.configPath())) {
      return { id: this.id, label: this.label, available: false, home: this.home, warning: "Hermes config not found", capabilities: this.capabilities };
    }

    return { id: this.id, label: this.label, available: true, home: this.home, capabilities: this.capabilities };
  }

  async getAgents(): Promise<RuntimeAgent[]> {
    const config = await this.readConfigSummary();
    const session = await this.getSessionStatus();
    return config.agents.map((agentId) => ({
      engineId: this.id,
      agentId,
      displayId: buildDisplayId(this.id, agentId),
      name: agentId,
      emoji: "⚕",
      model: `${config.providerId}/${config.modelId}`,
      session,
    }));
  }

  async getProviders(): Promise<RuntimeProvider[]> {
    const config = await this.readConfigSummary();
    return [{
      engineId: this.id,
      id: config.providerId,
      api: config.baseUrl,
      accessMode: "api_key",
      models: config.models,
      usedBy: config.agents.map((agentId) => ({
        id: agentId,
        emoji: "⚕",
        name: agentId,
        engineId: this.id,
        displayId: buildDisplayId(this.id, agentId),
      })),
    }];
  }

  async getSessions(_agentId: string): Promise<RuntimeSession[]> {
    return (await this.readSessionFiles())
      .map(({ file, data }) => {
        const updatedAt = parseTimestamp(data.last_updated || data.session_start) || getFileMtime(file);
        const sessionId = data.session_id || path.basename(file).replace(/^session_/, "").replace(/\.json$/, "");
        const messageCount = countAssistantMessages(data.messages);
        return {
          engineId: this.id,
          key: `hermes:${sessionId}`,
          type: data.platform || "cli",
          target: "",
          sessionId,
          updatedAt,
          totalTokens: estimateTokens(data.messages),
          contextTokens: 0,
          systemSent: false,
          messageCount,
        } as RuntimeSession & { messageCount: number };
      })
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async getStats(_agentId: string): Promise<{ daily: DayStat[]; weekly: DayStat[]; monthly: DayStat[] }> {
    const dayMap: Record<string, DayStat> = {};
    for (const { data } of await this.readSessionFiles()) {
      const date = (data.last_updated || data.session_start || "").slice(0, 10);
      if (!date) continue;
      if (!dayMap[date]) {
        dayMap[date] = { date, inputTokens: 0, outputTokens: 0, totalTokens: 0, messageCount: 0, avgResponseMs: 0 };
      }
      const usage = splitEstimatedTokens(data.messages);
      dayMap[date].inputTokens += usage.inputTokens;
      dayMap[date].outputTokens += usage.outputTokens;
      dayMap[date].totalTokens += usage.inputTokens + usage.outputTokens;
      dayMap[date].messageCount += countAssistantMessages(data.messages);
    }

    const daily = Object.values(dayMap).sort((a, b) => a.date.localeCompare(b.date));
    return { daily, ...aggregateWeeklyMonthly(daily) };
  }

  async getHealth(): Promise<EngineHealth> {
    const start = Date.now();
    const result = await this.runHermes(["status"], 15_000);
    const responseMs = Date.now() - start;
    if (result.ok) {
      return { engineId: this.id, ok: true, status: "healthy", detail: firstMeaningfulLine(result.stdout) || "Hermes status OK", responseMs };
    }
    return { engineId: this.id, ok: false, status: "warning", detail: result.error || result.stderr || "Hermes status unavailable", responseMs };
  }

  async testSession(_agentId: string, _sessionKey?: string): Promise<{ status: "ok" | "error" | "unsupported"; elapsed: number; reply?: string; error?: string }> {
    const start = Date.now();
    const result = await this.runHermes(["-z", "Health check: reply with OK"], 100_000);
    const elapsed = Date.now() - start;
    if (!result.ok) {
      return { status: "error", elapsed, error: result.error || result.stderr || "Hermes health check failed" };
    }
    return { status: "ok", elapsed, reply: result.stdout.trim().slice(0, 200) || "(no reply)" };
  }

  private async runHermes(args: string[], timeoutMs: number): Promise<CommandResult> {
    if (this.wslDistro) {
      const invocation = buildWslInvocation(this.wslDistro, this.bin, args);
      return this.commandRunner(invocation.command, invocation.args, timeoutMs);
    }
    return this.commandRunner(this.bin, args, timeoutMs);
  }

  private configPath(): string {
    if (this.wslDistro) return `${this.home.replace(/\/+$/, "")}/config.yaml`;
    return path.join(this.home, "config.yaml");
  }

  private sessionsDir(): string {
    if (this.wslDistro) return `${this.home.replace(/\/+$/, "")}/sessions`;
    return path.join(this.home, "sessions");
  }

  private async readConfigSummary(): Promise<HermesConfigSummary> {
    const text = await this.readText(this.configPath());
    const providerId = readYamlString(text, ["model", "provider"]) || readFirstProviderId(text) || readFirstYamlString(text, "name") || "default";
    const modelId = readYamlString(text, ["model", "default"]) || readTopLevelModelId(text) || "unknown";
    const baseUrl = readProviderBaseUrl(text, providerId) || readFirstYamlString(text, "base_url") || readFirstYamlString(text, "baseURL");
    const models = readModelEntries(text);
    const agents = readAgentIds(text);
    return {
      providerId,
      modelId: modelId === "unknown" && models[0] ? models[0].id : modelId,
      baseUrl,
      agents: agents.length ? agents : ["main"],
      models: models.length ? models : [{ id: modelId, name: modelId }],
    };
  }

  private async readSessionFiles(): Promise<Array<{ file: string; data: HermesSessionFile }>> {
    const dir = this.sessionsDir();
    if (this.wslDistro) {
      const filesResult = await this.runWslShell(`find ${shellQuote(dir)} -maxdepth 1 -type f -name 'session_*.json' 2>/dev/null | sort`);
      if (!filesResult.ok) return [];
      const files = filesResult.stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      const items = await Promise.all(files.map(async (file) => {
        const content = await this.readText(file);
        try {
          return { file, data: JSON.parse(content) as HermesSessionFile };
        } catch {
          return null;
        }
      }));
      return items.filter((item): item is { file: string; data: HermesSessionFile } => Boolean(item));
    }

    let files: string[] = [];
    try {
      files = fs.readdirSync(dir)
        .filter((name) => /^session_.+\.json$/.test(name))
        .map((name) => path.join(dir, name));
    } catch {
      return [];
    }

    return files.flatMap((file) => {
      try {
        return [{ file, data: JSON.parse(fs.readFileSync(file, "utf-8")) as HermesSessionFile }];
      } catch {
        return [];
      }
    });
  }

  private async getSessionStatus() {
    const sessions = await this.readSessionFiles();
    let lastActive: number | null = null;
    let totalTokens = 0;
    let messageCount = 0;
    for (const { file, data } of sessions) {
      const ts = parseTimestamp(data.last_updated || data.session_start) || getFileMtime(file);
      if (ts > (lastActive || 0)) lastActive = ts;
      totalTokens += estimateTokens(data.messages);
      messageCount += countAssistantMessages(data.messages);
    }
    return { lastActive, totalTokens, contextTokens: 0, sessionCount: sessions.length, messageCount, todayAvgResponseMs: 0, weeklyResponseMs: [], weeklyTokens: [] };
  }

  private async readText(filePath: string): Promise<string> {
    if (this.wslDistro) {
      const result = await this.runWslShell(`cat ${shellQuote(filePath)} 2>/dev/null`);
      return result.ok ? result.stdout : "";
    }
    return safeReadText(filePath);
  }

  private async runWslShell(script: string): Promise<CommandResult> {
    if (!this.wslDistro) return this.commandRunner("sh", ["-lc", script], 10_000);
    const invocation = buildWslInvocation(this.wslDistro, "sh", ["-lc", script]);
    return this.commandRunner(invocation.command, invocation.args, 10_000);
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

function safeReadText(filePath: string): string {
  try {
    return fs.readFileSync(filePath, "utf-8");
  } catch {
    return "";
  }
}

function readFirstYamlString(text: string, key: string): string | undefined {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = text.match(new RegExp(`^\\s*${escaped}:\\s*([^\\n#]+)`, "m"));
  return match?.[1]?.trim().replace(/^["']|["']$/g, "");
}

function readYamlString(text: string, pathParts: string[]): string | undefined {
  if (pathParts.length !== 2) return undefined;
  const [parent, child] = pathParts;
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    if (new RegExp(`^${parent}:\\s*$`).test(lines[i])) {
      for (let j = i + 1; j < lines.length; j++) {
        if (/^\S/.test(lines[j])) break;
        const match = lines[j].match(new RegExp(`^\\s+${child}:\\s*([^\\n#]+)`));
        if (match) return match[1].trim().replace(/^["']|["']$/g, "");
      }
    }
  }
  return undefined;
}

function readTopLevelModelId(text: string): string | undefined {
  const match = text.match(/^model:\s*\n\s+provider:\s*([^\n#]+)/m);
  if (match) {
    const models = readModelEntries(text);
    return models[0]?.id;
  }
  return readFirstYamlString(text, "model");
}

function readFirstProviderId(text: string): string | undefined {
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    if (!/^providers:\s*$/.test(lines[i])) continue;
    for (let j = i + 1; j < lines.length; j++) {
      if (/^\S/.test(lines[j])) break;
      const match = lines[j].match(/^\s{2}([A-Za-z0-9_.:-]+):\s*$/);
      if (match) return match[1];
    }
  }
  return undefined;
}

function readProviderBaseUrl(text: string, providerId: string): string | undefined {
  const block = readIndentedBlock(text, new RegExp(`^\\s{2}${providerId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:\\s*$`), 2);
  return block.match(/^\s+base_url:\s*([^\n#]+)/m)?.[1]?.trim().replace(/^["']|["']$/g, "");
}

function readModelEntries(text: string): Array<{ id: string; name: string; contextWindow?: number; maxTokens?: number }> {
  const entries: Array<{ id: string; name: string; contextWindow?: number; maxTokens?: number }> = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const modelsMatch = lines[i].match(/^(\s*)models:\s*$/);
    if (!modelsMatch) continue;
    const modelsIndent = modelsMatch[1].length;
    for (let j = i + 1; j < lines.length; j++) {
      const line = lines[j];
      if (line.trim() && leadingSpaces(line) <= modelsIndent) break;
      const match = line.match(/^(\s+)([A-Za-z0-9_.:-]+):\s*$/);
      if (!match) continue;
      const indent = match[1].length;
      if (indent !== modelsIndent + 2 && indent !== modelsIndent + 4) continue;
      const id = match[2];
      if (["options", "variants", "limit", "agent", "models"].includes(id)) continue;
      const block = lines.slice(j + 1, j + 30).join("\n");
    const name = block.match(/^\s+name:\s*([^\n#]+)/m)?.[1]?.trim().replace(/^["']|["']$/g, "") || id;
    const contextWindow = numberFromMatch(block.match(/(?:context|context_length):\s*(\d+)/));
    const maxTokens = numberFromMatch(block.match(/(?:output|max_tokens):\s*(\d+)/));
    if (!entries.some((entry) => entry.id === id)) entries.push({ id, name, contextWindow, maxTokens });
    }
  }
  return entries.filter((entry) => !["openai", "provider"].includes(entry.id));
}

function readIndentedBlock(text: string, startPattern: RegExp, startIndent: number): string {
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    if (!startPattern.test(lines[i])) continue;
    const block: string[] = [];
    for (let j = i + 1; j < lines.length; j++) {
      const line = lines[j];
      if (line.trim() && leadingSpaces(line) <= startIndent) break;
      block.push(line);
    }
    return block.join("\n");
  }
  return "";
}

function leadingSpaces(line: string): number {
  return line.match(/^ */)?.[0].length || 0;
}

function readAgentIds(text: string): string[] {
  const ids = new Set<string>();
  const agentIndex = text.search(/^\s*agent:\s*$/m);
  if (agentIndex < 0) return [];
  const tail = text.slice(agentIndex).split(/\r?\n/).slice(1, 40);
  for (const line of tail) {
    if (/^\S/.test(line)) break;
    const match = line.match(/^\s{4,}([A-Za-z0-9_-]+):\s*({}|\s*)$/);
    if (match) ids.add(match[1]);
  }
  return Array.from(ids);
}

function numberFromMatch(match: RegExpMatchArray | null): number | undefined {
  if (!match) return undefined;
  const value = Number(match[1]);
  return Number.isFinite(value) ? value : undefined;
}

function parseTimestamp(value?: string): number | null {
  if (!value) return null;
  const ts = new Date(value).getTime();
  return Number.isFinite(ts) ? ts : null;
}

function getFileMtime(file: string): number {
  try {
    return fs.statSync(file).mtimeMs;
  } catch {
    return 0;
  }
}

function countAssistantMessages(messages?: HermesSessionFile["messages"]): number {
  return (messages || []).filter((message) => message.role === "assistant").length;
}

function splitEstimatedTokens(messages?: HermesSessionFile["messages"]): { inputTokens: number; outputTokens: number } {
  let inputTokens = 0;
  let outputTokens = 0;
  for (const message of messages || []) {
    const estimated = estimateTextTokens(message.content);
    if (message.role === "assistant") outputTokens += estimated;
    else inputTokens += estimated;
  }
  return { inputTokens, outputTokens };
}

function estimateTokens(messages?: HermesSessionFile["messages"]): number {
  const split = splitEstimatedTokens(messages);
  return split.inputTokens + split.outputTokens;
}

function estimateTextTokens(value: unknown): number {
  const text = typeof value === "string" ? value : JSON.stringify(value || "");
  return Math.ceil(text.length / 4);
}

function aggregateWeeklyMonthly(daily: DayStat[]): { weekly: DayStat[]; monthly: DayStat[] } {
  const weekMap: Record<string, DayStat> = {};
  const monthMap: Record<string, DayStat> = {};
  for (const dayStat of daily) {
    const dt = new Date(`${dayStat.date}T00:00:00Z`);
    const day = dt.getUTCDay();
    const mondayOffset = day === 0 ? -6 : 1 - day;
    const monday = new Date(dt.getTime() + mondayOffset * 86400000);
    const weekKey = monday.toISOString().slice(0, 10);
    const monthKey = dayStat.date.slice(0, 7);
    addDayStat(weekMap, weekKey, dayStat);
    addDayStat(monthMap, monthKey, dayStat);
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

function firstMeaningfulLine(text: string): string {
  return text.split(/\r?\n/).map((line) => line.trim()).find(Boolean) || "";
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

function toPosixPath(value: string): string {
  return value.replace(/\\/g, "/");
}
