import fs from "fs";
import os from "os";
import path from "path";
import type { RuntimeAgent, RuntimeSession } from "@/lib/engines";
import { buildTaskBoardData } from "./agent-activity-summary";
import { buildRuntimeOfficeActivities } from "./pixel-office/runtimeActivity";

export interface HermesPlatformResult {
  agentId: string;
  platform: string;
  ok: boolean;
  detail?: string;
  error?: string;
  elapsed: number;
}

export interface HermesRecoveryIssue {
  id: string;
  agentId: string;
  sessionId: string;
  path: string;
  severity: "healthy" | "warning" | "critical";
  type: "empty" | "parse-error" | "stale";
  detail: string;
  size: number;
  modifiedAt: number;
}

export interface HermesSkillInfo {
  id: string;
  name: string;
  description: string;
  emoji: string;
  source: string;
  location: string;
  usedBy: string[];
}

const STALE_MS = 14 * 24 * 60 * 60 * 1000;

export function buildHermesPlatformResults(agents: RuntimeAgent[], sessionsByAgent: Map<string, RuntimeSession[]>): HermesPlatformResult[] {
  const results: HermesPlatformResult[] = [];
  for (const agent of agents) {
    const sessions = sessionsByAgent.get(agent.agentId) || [];
    const grouped = new Map<string, RuntimeSession[]>();
    for (const session of sessions) {
      const platform = session.type || "cli";
      grouped.set(platform, [...(grouped.get(platform) || []), session]);
    }
    if (grouped.size === 0) {
      results.push({
        agentId: agent.displayId,
        platform: "cli",
        ok: false,
        error: "No Hermes sessions found",
        elapsed: 0,
      });
      continue;
    }
    for (const [platform, platformSessions] of grouped) {
      const latest = platformSessions.sort((a, b) => b.updatedAt - a.updatedAt)[0];
      results.push({
        agentId: agent.displayId,
        platform,
        ok: latest.updatedAt > 0,
        detail: `${platformSessions.length} session(s), latest ${latest.sessionId || latest.key}`,
        elapsed: 0,
      });
    }
  }
  return results;
}

export function buildHermesTaskBoard(agents: RuntimeAgent[]) {
  return buildTaskBoardData(buildRuntimeOfficeActivities("hermes", agents));
}

export function scanHermesRecovery(home = process.env.HERMES_HOME || path.join(os.homedir(), ".hermes")) {
  const sessionsDir = path.join(home, "sessions");
  const issues: HermesRecoveryIssue[] = [];
  let journalCount = 0;
  let entries: string[] = [];
  try {
    entries = fs.readdirSync(sessionsDir).filter((name) => /^session_.+\.json$/.test(name));
  } catch {
    entries = [];
  }

  for (const name of entries) {
    const filePath = path.join(sessionsDir, name);
    let stat: fs.Stats;
    try {
      stat = fs.statSync(filePath);
    } catch {
      continue;
    }
    journalCount += 1;
    const sessionId = name.replace(/^session_/, "").replace(/\.json$/, "");
    const base = {
      agentId: "hermes:main",
      sessionId,
      path: filePath,
      size: stat.size,
      modifiedAt: stat.mtimeMs,
    };
    if (stat.size === 0) {
      issues.push({ ...base, id: `hermes:${sessionId}:empty`, severity: "critical", type: "empty", detail: "Hermes session JSON is empty" });
      continue;
    }
    try {
      JSON.parse(fs.readFileSync(filePath, "utf-8"));
    } catch {
      issues.push({ ...base, id: `hermes:${sessionId}:parse`, severity: "critical", type: "parse-error", detail: "Hermes session JSON is malformed" });
      continue;
    }
    if (Date.now() - stat.mtimeMs > STALE_MS && stat.size < 16) {
      issues.push({ ...base, id: `hermes:${sessionId}:stale`, severity: "warning", type: "stale", detail: "Very small Hermes session has not changed for more than 14 days" });
    }
  }

  return {
    checkedAt: Date.now(),
    engineId: "hermes" as const,
    summary: {
      agents: journalCount > 0 ? 1 : 0,
      journals: journalCount,
      trajectories: 0,
      issues: issues.length,
      critical: issues.filter((issue) => issue.severity === "critical").length,
      warning: issues.filter((issue) => issue.severity === "warning").length,
    },
    agents: [{ agentId: "hermes:main", journalCount, trajectoryCount: 0 }],
    issues,
  };
}

export function listHermesSkills(home = process.env.HERMES_HOME || path.join(os.homedir(), ".hermes")) {
  const skills = scanSkillsDir(path.join(home, "skills"), "custom");
  return {
    engineId: "hermes" as const,
    skills,
    agents: { "hermes:main": { name: "main", emoji: "⚕" } },
    total: skills.length,
  };
}

function scanSkillsDir(dir: string, source: string): HermesSkillInfo[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).sort().flatMap((name) => {
    const skillPath = path.join(dir, name, "SKILL.md");
    if (!fs.existsSync(skillPath)) return [];
    const content = fs.readFileSync(skillPath, "utf-8");
    const fm = parseFrontmatter(content);
    return [{
      id: name,
      name: fm.name || name,
      description: fm.description || "",
      emoji: fm.emoji || "⚕",
      source,
      location: skillPath,
      usedBy: [],
    }];
  });
}

function parseFrontmatter(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!content.startsWith("---")) return result;
  const parts = content.split("---", 3);
  if (parts.length < 3) return result;
  const fm = parts[1];
  const nameMatch = fm.match(/^name:\s*(.+)/m);
  if (nameMatch) result.name = nameMatch[1].trim().replace(/^["']|["']$/g, "");
  const descMatch = fm.match(/^description:\s*["']?(.+?)["']?\s*$/m);
  if (descMatch) result.description = descMatch[1].trim().replace(/^["']|["']$/g, "");
  const emojiMatch = fm.match(/"emoji":\s*"([^"]+)"/);
  if (emojiMatch) result.emoji = emojiMatch[1];
  return result;
}
