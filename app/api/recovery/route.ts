import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { normalizeEngineId } from "@/lib/engines";
import { scanHermesRecovery } from "@/lib/hermes-deep-features";
import { OPENCLAW_AGENTS_DIR } from "@/lib/openclaw-paths";

const MAX_LINES_TO_VALIDATE = 5000;
const STALE_MS = 14 * 24 * 60 * 60 * 1000;

type RecoverySeverity = "healthy" | "warning" | "critical";
type RecoveryIssue = {
  id: string;
  agentId: string;
  sessionId: string;
  path: string;
  severity: RecoverySeverity;
  type: "empty" | "parse-error" | "trajectory-orphan" | "deleted-marker" | "stale";
  detail: string;
  size: number;
  modifiedAt: number;
};

function listAgentIds(): string[] {
  try {
    return fs.readdirSync(OPENCLAW_AGENTS_DIR, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
      .map((entry) => entry.name);
  } catch {
    return [];
  }
}

function validateJsonl(filePath: string): { lines: number; malformed: number; firstErrorLine?: number } {
  let content = "";
  try {
    content = fs.readFileSync(filePath, "utf-8");
  } catch {
    return { lines: 0, malformed: 1, firstErrorLine: 1 };
  }
  const lines = content.split(/\r?\n/).filter((line) => line.trim().length > 0);
  let malformed = 0;
  let firstErrorLine: number | undefined;
  for (let i = 0; i < Math.min(lines.length, MAX_LINES_TO_VALIDATE); i++) {
    try {
      JSON.parse(lines[i]);
    } catch {
      malformed += 1;
      if (!firstErrorLine) firstErrorLine = i + 1;
    }
  }
  return { lines: lines.length, malformed, firstErrorLine };
}

function sessionIdFromName(name: string): string {
  return name
    .replace(/\.deleted\.\d+$/i, "")
    .replace(/\.trajectory\.jsonl$/i, "")
    .replace(/\.jsonl$/i, "");
}

function scanAgent(agentId: string): { journalCount: number; trajectoryCount: number; issues: RecoveryIssue[] } {
  const sessionsDir = path.join(OPENCLAW_AGENTS_DIR, agentId, "sessions");
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(sessionsDir, { withFileTypes: true });
  } catch {
    return { journalCount: 0, trajectoryCount: 0, issues: [] };
  }

  const files = entries.filter((entry) => entry.isFile()).map((entry) => entry.name);
  const journalSet = new Set(files.filter((name) => name.endsWith(".jsonl") && !name.endsWith(".trajectory.jsonl") && !name.includes(".deleted.")).map(sessionIdFromName));
  const issues: RecoveryIssue[] = [];
  let journalCount = 0;
  let trajectoryCount = 0;

  for (const name of files) {
    if (!name.endsWith(".jsonl") && !name.includes(".jsonl.deleted.")) continue;
    const full = path.join(sessionsDir, name);
    let stat: fs.Stats;
    try {
      stat = fs.statSync(full);
    } catch {
      continue;
    }
    const sessionId = sessionIdFromName(name);
    const base = {
      agentId,
      sessionId,
      path: full,
      size: stat.size,
      modifiedAt: stat.mtimeMs,
    };

    if (name.includes(".deleted.")) {
      issues.push({
        ...base,
        id: `${agentId}:${name}:deleted`,
        severity: "warning",
        type: "deleted-marker",
        detail: "Deleted journal marker retained on disk",
      });
      continue;
    }

    if (name.endsWith(".trajectory.jsonl")) {
      trajectoryCount += 1;
      if (!journalSet.has(sessionId)) {
        issues.push({
          ...base,
          id: `${agentId}:${name}:orphan`,
          severity: "warning",
          type: "trajectory-orphan",
          detail: "Trajectory exists without a main session journal",
        });
      }
      continue;
    }

    journalCount += 1;
    if (stat.size === 0) {
      issues.push({
        ...base,
        id: `${agentId}:${name}:empty`,
        severity: "critical",
        type: "empty",
        detail: "Session journal is empty",
      });
      continue;
    }

    const validation = validateJsonl(full);
    if (validation.malformed > 0) {
      issues.push({
        ...base,
        id: `${agentId}:${name}:parse`,
        severity: "critical",
        type: "parse-error",
        detail: `${validation.malformed} malformed JSONL line(s), first at ${validation.firstErrorLine}`,
      });
    }

    if (Date.now() - stat.mtimeMs > STALE_MS && validation.lines <= 1) {
      issues.push({
        ...base,
        id: `${agentId}:${name}:stale`,
        severity: "warning",
        type: "stale",
        detail: "Very small journal has not changed for more than 14 days",
      });
    }
  }

  return { journalCount, trajectoryCount, issues };
}

export async function GET(req: Request) {
  const engine = normalizeEngineId(new URL(req.url).searchParams.get("engine"));
  if (engine !== "openclaw") {
    return NextResponse.json(scanHermesRecovery());
  }
  const agents = listAgentIds();
  const scans = agents.map((agentId) => ({ agentId, ...scanAgent(agentId) }));
  const issues = scans.flatMap((scan) => scan.issues).sort((a, b) => {
    const sev = (s: RecoverySeverity) => s === "critical" ? 2 : s === "warning" ? 1 : 0;
    return sev(b.severity) - sev(a.severity) || b.modifiedAt - a.modifiedAt;
  });

  return NextResponse.json({
    checkedAt: Date.now(),
    summary: {
      agents: scans.length,
      journals: scans.reduce((sum, scan) => sum + scan.journalCount, 0),
      trajectories: scans.reduce((sum, scan) => sum + scan.trajectoryCount, 0),
      issues: issues.length,
      critical: issues.filter((issue) => issue.severity === "critical").length,
      warning: issues.filter((issue) => issue.severity === "warning").length,
    },
    agents: scans.map(({ issues: _issues, ...scan }) => scan),
    issues,
  });
}
