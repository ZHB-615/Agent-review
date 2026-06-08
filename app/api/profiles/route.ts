import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { OPENCLAW_AGENTS_DIR, OPENCLAW_CONFIG_PATH, OPENCLAW_HOME } from "@/lib/openclaw-paths";
import { readJsonFileSync } from "@/lib/json";
import { listEngineAdapters } from "@/lib/engines";

type RuntimeProfile = {
  id: string;
  name: string;
  model: string;
  workspace: string | null;
  agentDir: string | null;
  channels: string[];
  providers: string[];
  authProfiles: string[];
  hasIdentity: boolean;
};

function pathExists(target: string | null | undefined): boolean {
  if (!target) return false;
  try {
    fs.accessSync(target);
    return true;
  } catch {
    return false;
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

function providerFromModel(model: string): string | null {
  const index = model.indexOf("/");
  if (index <= 0) return null;
  return model.slice(0, index);
}

function identityPath(agentId: string, agentDir: string | null, workspace: string | null): string | null {
  const candidates = [
    agentDir ? path.join(agentDir, "IDENTITY.md") : null,
    workspace ? path.join(workspace, "IDENTITY.md") : null,
    path.join(OPENCLAW_AGENTS_DIR, agentId, "agent", "IDENTITY.md"),
    agentId === "main" ? path.join(OPENCLAW_HOME, "workspace", "IDENTITY.md") : null,
  ].filter(Boolean) as string[];
  return candidates.find(pathExists) || null;
}

function unique(values: Array<string | null | undefined>): string[] {
  return Array.from(new Set(values.filter((value): value is string => Boolean(value && value.trim()))));
}

export async function GET() {
  try {
    const engineAdapters = listEngineAdapters();
    const [engines, runtimeAgentGroups, runtimeProviderGroups] = await Promise.all([
      Promise.all(engineAdapters.map((adapter) => adapter.describe())),
      Promise.all(engineAdapters.map(async (adapter) => {
        try { return await adapter.getAgents(); } catch { return []; }
      })),
      Promise.all(engineAdapters.map(async (adapter) => {
        try { return await adapter.getProviders(); } catch { return []; }
      })),
    ]);
    const config = readJsonFileSync<any>(OPENCLAW_CONFIG_PATH);
    const agentDefaults = config.agents?.defaults || {};
    const defaultModel = normalizeModelRef(agentDefaults.model, "unknown");
    const fallbackModels = Array.isArray(agentDefaults.model?.fallbacks)
      ? agentDefaults.model.fallbacks
      : Array.isArray(agentDefaults.fallbacks)
        ? agentDefaults.fallbacks
        : [];
    const configuredAgents = Array.isArray(config.agents?.list) ? config.agents.list : [];
    const bindings = Array.isArray(config.bindings) ? config.bindings : [];
    const channels = config.channels && typeof config.channels === "object" ? config.channels : {};
    const authProfiles = config.auth?.profiles && typeof config.auth.profiles === "object" ? config.auth.profiles : {};
    const providerIds = unique([
      ...Object.keys(config.models?.providers || {}),
      ...Object.keys(authProfiles).map((key) => authProfiles[key]?.provider || key.split(":")[0]),
      providerFromModel(defaultModel),
      ...fallbackModels.map(providerFromModel),
    ]);

    let agentList = configuredAgents;
    if (agentList.length === 0) {
      try {
        agentList = fs.readdirSync(OPENCLAW_AGENTS_DIR, { withFileTypes: true })
          .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
          .map((entry) => ({ id: entry.name }));
      } catch {}
    }
    if (agentList.length === 0) agentList = [{ id: "main" }];

    const profiles: RuntimeProfile[] = agentList.map((agent: any) => {
      const id = String(agent.id || "main");
      const model = normalizeModelRef(agent.model, defaultModel);
      const modelProvider = providerFromModel(model);
      const agentBindings = bindings.filter((binding: any) => binding?.agentId === id);
      const boundChannels = agentBindings.map((binding: any) => binding?.match?.channel);
      const implicitChannels = id === "main"
        ? Object.entries(channels)
            .filter(([, cfg]) => cfg && typeof cfg === "object" && (cfg as any).enabled !== false)
            .map(([channel]) => channel)
        : [];
      const workspace = typeof agent.workspace === "string" && agent.workspace.trim()
        ? agent.workspace
        : path.join(OPENCLAW_HOME, id === "main" ? "workspace" : `workspace-${id}`);
      const agentDir = typeof agent.agentDir === "string" && agent.agentDir.trim()
        ? agent.agentDir
        : path.join(OPENCLAW_AGENTS_DIR, id);
      const identity = identityPath(id, agentDir, workspace);
      const profileAuth = unique([
        ...Object.keys(authProfiles).filter((key) => key === modelProvider || key.startsWith(`${modelProvider}:`)),
        ...agentBindings.map((binding: any) => binding?.match?.accountId),
      ]);

      return {
        id,
        name: agent.name || id,
        model,
        workspace,
        agentDir,
        channels: unique([...boundChannels, ...implicitChannels]),
        providers: unique([modelProvider]),
        authProfiles: profileAuth,
        hasIdentity: Boolean(identity),
      };
    });

    return NextResponse.json({
      openclawHome: OPENCLAW_HOME,
      configPath: OPENCLAW_CONFIG_PATH,
      defaults: {
        model: defaultModel,
        fallbacks: fallbackModels,
      },
      summary: {
        agents: profiles.length,
        providers: providerIds.length,
        channels: Object.keys(channels).length,
        authProfiles: Object.keys(authProfiles).length,
        runtimeAgents: runtimeAgentGroups.flat().length,
        engines: engines.length,
      },
      engines,
      runtimeProfiles: runtimeAgentGroups.flat(),
      runtimeProviders: runtimeProviderGroups.flat(),
      providers: providerIds,
      channels: Object.entries(channels).map(([id, cfg]) => ({
        id,
        enabled: !(cfg && typeof cfg === "object" && (cfg as any).enabled === false),
      })),
      profiles,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || "Failed to load profiles" }, { status: 500 });
  }
}
