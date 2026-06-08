import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { OPENCLAW_AGENTS_DIR, OPENCLAW_CONFIG_PATH, OPENCLAW_HOME, OPENCLAW_PIXEL_OFFICE_DIR } from "@/lib/openclaw-paths";
import { listEngineAdapters } from "@/lib/engines";
import { readJsonFileSync } from "@/lib/json";
import { getGatewayHealthSnapshot } from "@/app/api/gateway-health/route";

type CheckStatus = "healthy" | "warning" | "critical";

interface DiagnosticCheck {
  id: string;
  label: string;
  status: CheckStatus;
  detail: string;
}

function pathExists(target: string): boolean {
  try {
    fs.accessSync(target);
    return true;
  } catch {
    return false;
  }
}

function directoryCount(target: string): number {
  try {
    return fs.readdirSync(target, { withFileTypes: true }).filter((entry) => entry.isDirectory() && !entry.name.startsWith(".")).length;
  } catch {
    return 0;
  }
}

function fileCount(target: string, predicate: (name: string) => boolean): number {
  try {
    return fs.readdirSync(target).filter(predicate).length;
  } catch {
    return 0;
  }
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function directorySize(target: string, maxFiles = 2500): { bytes: number; files: number; truncated: boolean } {
  let bytes = 0;
  let files = 0;
  const walk = (dir: string) => {
    if (files >= maxFiles) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (files >= maxFiles) return;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        files += 1;
        try {
          bytes += fs.statSync(full).size;
        } catch {}
      }
    }
  };
  walk(target);
  return { bytes, files, truncated: files >= maxFiles };
}

async function readGatewayHealth(): Promise<{ status: CheckStatus; detail: string; responseMs?: number; version?: string }> {
  try {
    const data = await getGatewayHealthSnapshot();
    if (data.ok && data.status === "healthy") {
      return { status: "healthy", detail: `${data.responseMs ?? "-"}ms`, responseMs: data.responseMs, version: data.openclawVersion };
    }
    if (data.ok) {
      return { status: "warning", detail: `${data.status || "degraded"} · ${data.responseMs ?? "-"}ms`, responseMs: data.responseMs, version: data.openclawVersion };
    }
    return { status: "critical", detail: data.error || "Gateway unavailable", responseMs: data.responseMs, version: data.openclawVersion };
  } catch (err: any) {
    return { status: "critical", detail: err?.message || "Gateway health check failed" };
  }
}

export async function GET() {
  const checkedAt = Date.now();
  const checks: DiagnosticCheck[] = [];
  const configExists = pathExists(OPENCLAW_CONFIG_PATH);
  const config = configExists ? readJsonFileSync<any>(OPENCLAW_CONFIG_PATH) : {};
  const agents = Array.isArray(config?.agents?.list) ? config.agents.list : [];
  const providers = config?.models?.providers && typeof config.models.providers === "object" ? Object.keys(config.models.providers) : [];
  const gateway = await readGatewayHealth();
  const engineAdapters = listEngineAdapters();
  const engines = await Promise.all(engineAdapters.map((adapter) => adapter.describe()));
  const agentDirs = directoryCount(OPENCLAW_AGENTS_DIR);
  const totalSessions = agents.reduce((sum: number, agent: any) => {
    const sessionsDir = path.join(OPENCLAW_AGENTS_DIR, String(agent.id || ""), "sessions");
    return sum + fileCount(sessionsDir, (name) => name.endsWith(".jsonl") && !name.includes(".deleted."));
  }, 0);
  const storage = directorySize(OPENCLAW_HOME);

  checks.push({
    id: "home",
    label: "OpenClaw Home",
    status: pathExists(OPENCLAW_HOME) ? "healthy" : "critical",
    detail: OPENCLAW_HOME,
  });
  for (const engine of engines) {
    checks.push({
      id: `engine:${engine.id}`,
      label: `${engine.label} engine`,
      status: engine.available ? "healthy" : "warning",
      detail: engine.available ? `${engine.home || engine.id} · ${engine.capabilities.length} capabilities` : (engine.warning || `${engine.label} unavailable`),
    });
  }
  checks.push({
    id: "config",
    label: "Configuration",
    status: configExists ? "healthy" : "critical",
    detail: configExists ? `${agents.length} agents / ${providers.length} providers` : `${OPENCLAW_CONFIG_PATH} missing`,
  });
  checks.push({
    id: "gateway",
    label: "Gateway",
    status: gateway.status,
    detail: gateway.version ? `${gateway.detail} / ${gateway.version}` : gateway.detail,
  });
  checks.push({
    id: "agents",
    label: "Agent directories",
    status: agentDirs >= agents.length && agents.length > 0 ? "healthy" : agentDirs > 0 ? "warning" : "critical",
    detail: `${agentDirs}/${agents.length} configured agents found`,
  });
  checks.push({
    id: "sessions",
    label: "Session journals",
    status: totalSessions > 0 ? "healthy" : "warning",
    detail: `${totalSessions} jsonl files`,
  });
  checks.push({
    id: "pixel-office",
    label: "Pixel office state",
    status: pathExists(OPENCLAW_PIXEL_OFFICE_DIR) ? "healthy" : "warning",
    detail: pathExists(OPENCLAW_PIXEL_OFFICE_DIR) ? OPENCLAW_PIXEL_OFFICE_DIR : "state directory not created yet",
  });
  checks.push({
    id: "storage",
    label: "Local storage scan",
    status: storage.truncated ? "warning" : "healthy",
    detail: `${formatBytes(storage.bytes)} across ${storage.files}${storage.truncated ? "+" : ""} files`,
  });

  const summary = {
    critical: checks.filter((check) => check.status === "critical").length,
    warning: checks.filter((check) => check.status === "warning").length,
    healthy: checks.filter((check) => check.status === "healthy").length,
  };

  return NextResponse.json({
    checkedAt,
    summary,
    openclawHome: OPENCLAW_HOME,
    engines,
    gateway,
    counts: {
      agents: agents.length,
      providers: providers.length,
      agentDirectories: agentDirs,
      sessionJournals: totalSessions,
    },
    checks,
  });
}
