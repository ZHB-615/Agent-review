import fs from "fs";
import path from "path";
import os from "os";
import { buildWslInvocation, runCommand, type CommandResult } from "./engines/command";

export const MAX_FILES_PER_ROOT = 120;
export const MAX_SCAN_DEPTH = 6;
export const PREVIEW_BYTES = 1200;

const GOAL_NAME_RE = /(goal|plan|task|todo|report|summary|prd|checklist)/i;
const TEXT_EXTENSIONS = new Set([".md", ".txt", ".json", ".jsonl"]);

export type GoalSource = "project" | "openclaw" | "hermes";

export type GoalKind = "goal" | "plan" | "report" | "task" | "summary" | "document";

export type GoalArtifact = {
  id: string;
  title: string;
  path: string;
  source: GoalSource;
  kind: GoalKind;
  size: number;
  modifiedAt: number;
  preview: string;
};

export type GoalSummary = {
  total: number;
  project: number;
  openclaw: number;
  hermes: number;
  byKind: Record<string, number>;
};

type WslGoalRow = {
  relative: string;
  path: string;
  size: number;
  modifiedAt: number;
  preview: string;
};

export type WslGoalScanOptions = {
  distro: string;
  home?: string;
  commandRunner?: (command: string, args?: string[], timeoutMs?: number) => Promise<CommandResult>;
};

export function classifyGoalArtifact(name: string): GoalKind {
  const lower = name.toLowerCase();
  if (lower.includes("goal")) return "goal";
  if (lower.includes("plan") || lower.includes("prd") || lower.includes("checklist")) return "plan";
  if (lower.includes("report")) return "report";
  if (lower.includes("task") || lower.includes("todo")) return "task";
  if (lower.includes("summary")) return "summary";
  return "document";
}

function isCandidate(filePath: string): boolean {
  const ext = path.extname(filePath).toLowerCase();
  if (!TEXT_EXTENSIONS.has(ext)) return false;
  return GOAL_NAME_RE.test(path.basename(filePath)) || GOAL_NAME_RE.test(filePath);
}

function readPreview(filePath: string): string {
  try {
    const fd = fs.openSync(filePath, "r");
    try {
      const buffer = Buffer.alloc(PREVIEW_BYTES);
      const read = fs.readSync(fd, buffer, 0, PREVIEW_BYTES, 0);
      return buffer.subarray(0, read).toString("utf-8").replace(/\s+/g, " ").trim();
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return "";
  }
}

function normalizeRelative(relative: string): string {
  return relative.replace(/\\/g, "/").replace(/^\/+/, "");
}

function shQuote(value: string): string {
  return `'${value.replace(/'/g, "'\"'\"'")}'`;
}

export function scanGoalRoot(source: GoalSource, root: string): GoalArtifact[] {
  const artifacts: GoalArtifact[] = [];
  const resolvedRoot = path.resolve(root);
  const walk = (dir: string, depth: number) => {
    if (artifacts.length >= MAX_FILES_PER_ROOT || depth > MAX_SCAN_DEPTH) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (artifacts.length >= MAX_FILES_PER_ROOT) return;
      if (entry.name.startsWith(".") || entry.name === "node_modules" || entry.name === "target") continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full, depth + 1);
        continue;
      }
      if (!entry.isFile() || !isCandidate(full)) continue;
      try {
        const stat = fs.statSync(full);
        const relative = normalizeRelative(path.relative(resolvedRoot, full));
        artifacts.push({
          id: `${source}:${relative}`,
          title: path.basename(full, path.extname(full)).replace(/[-_]+/g, " "),
          path: full,
          source,
          kind: classifyGoalArtifact(full),
          size: stat.size,
          modifiedAt: stat.mtimeMs,
          preview: readPreview(full),
        });
      } catch {}
    }
  };
  walk(resolvedRoot, 0);
  return artifacts;
}

function shellScriptForWslScan(home: string): string {
  const payload = {
    home,
    maxFiles: MAX_FILES_PER_ROOT,
    maxDepth: MAX_SCAN_DEPTH,
    previewBytes: PREVIEW_BYTES,
  };
  const code = [
      "import json, os, re, sys",
      `cfg = json.loads(${JSON.stringify(JSON.stringify(payload))})`,
      "home = os.path.expanduser(cfg['home'])",
      "name_re = re.compile(r'(goal|plan|task|todo|report|summary|prd|checklist)', re.I)",
      "exts = {'.md', '.txt', '.json', '.jsonl'}",
      "rows = []",
      "if os.path.isdir(home):",
      "    for root, dirs, files in os.walk(home):",
      "        rel_root = os.path.relpath(root, home)",
      "        depth = 0 if rel_root == '.' else rel_root.count(os.sep) + 1",
      "        if depth > cfg['maxDepth']:",
      "            dirs[:] = []",
      "            continue",
      "        dirs[:] = [d for d in dirs if not d.startswith('.') and d not in ('node_modules', 'target')]",
      "        for name in files:",
      "            if len(rows) >= cfg['maxFiles']:",
      "                break",
      "            full = os.path.join(root, name)",
      "            ext = os.path.splitext(name)[1].lower()",
      "            rel = os.path.relpath(full, home).replace(os.sep, '/')",
      "            if ext not in exts or not (name_re.search(name) or name_re.search(rel)):",
      "                continue",
      "            try:",
      "                stat = os.stat(full)",
      "                with open(full, 'rb') as fh:",
      "                    preview = fh.read(cfg['previewBytes']).decode('utf-8', 'ignore')",
      "                rows.append({'relative': rel, 'path': full, 'size': stat.st_size, 'modifiedAt': stat.st_mtime * 1000, 'preview': re.sub(r'\\s+', ' ', preview).strip()})",
      "            except Exception:",
      "                pass",
      "        if len(rows) >= cfg['maxFiles']:",
      "            break",
      "print(json.dumps(rows, ensure_ascii=False))",
    ].join("\n");
  return ["python3", "-c", shQuote(code)].join(" ");
}

export async function scanHermesWslGoals(options: WslGoalScanOptions): Promise<GoalArtifact[]> {
  const home = options.home || "~/.hermes";
  const runner = options.commandRunner || runCommand;
  const invocation = buildWslInvocation(options.distro, "sh", ["-lc", shellScriptForWslScan(home)]);
  const result = await runner(invocation.command, invocation.args, 15_000);
  if (!result.ok) return [];
  let rows: WslGoalRow[];
  try {
    rows = JSON.parse(result.stdout) as WslGoalRow[];
  } catch {
    return [];
  }
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((row) => row && typeof row.relative === "string" && typeof row.path === "string")
    .map((row) => {
      const relative = normalizeRelative(row.relative);
      return {
        id: `hermes:${relative}`,
        title: path.posix.basename(relative, path.posix.extname(relative)).replace(/[-_]+/g, " "),
        path: row.path,
        source: "hermes",
        kind: classifyGoalArtifact(relative),
        size: Number(row.size) || 0,
        modifiedAt: Number(row.modifiedAt) || 0,
        preview: typeof row.preview === "string" ? row.preview : "",
      };
    });
}

export function nativeHermesHome(): string {
  return process.env.HERMES_HOME || path.join(os.homedir(), ".hermes");
}

export function summarizeGoalArtifacts(artifacts: GoalArtifact[]): GoalSummary {
  const byKind = artifacts.reduce<Record<string, number>>((acc, artifact) => {
    acc[artifact.kind] = (acc[artifact.kind] || 0) + 1;
    return acc;
  }, {});

  return {
    total: artifacts.length,
    project: artifacts.filter((artifact) => artifact.source === "project").length,
    openclaw: artifacts.filter((artifact) => artifact.source === "openclaw").length,
    hermes: artifacts.filter((artifact) => artifact.source === "hermes").length,
    byKind,
  };
}
