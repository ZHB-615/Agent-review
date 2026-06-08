import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import os from "os";
import { buildWslInvocation, runCommand } from "@/lib/engines/command";
import { OPENCLAW_HOME } from "@/lib/openclaw-paths";

const LOG_TAIL_VALUES = new Set([100, 200, 500, 1000]);
const DEFAULT_TAIL = 200;
const MAX_READ_BYTES = 4 * 1024 * 1024;

type LogSource = {
  key: string;
  label: string;
  engineId: "dashboard" | "openclaw" | "hermes";
  filePath: string;
  wslDistro?: string;
};

function repoRoot(): string {
  return process.cwd();
}

function logSources(): LogSource[] {
  const root = repoRoot();
  const hermesHome = process.env.HERMES_HOME || path.join(os.homedir(), ".hermes");
  const hermesWslDistro = process.env.HERMES_WSL_DISTRO;
  return [
    {
      key: "dashboard",
      label: "Dashboard",
      engineId: "dashboard",
      filePath: path.join(root, "openclaw-bot-dashboard.log"),
    },
    {
      key: "next",
      label: "Next.js",
      engineId: "dashboard",
      filePath: path.join(root, ".next", "dev", "logs", "next-development.log"),
    },
    {
      key: "openclaw",
      label: "OpenClaw",
      engineId: "openclaw",
      filePath: path.join(OPENCLAW_HOME, "logs", "openclaw.log"),
    },
    {
      key: "gateway",
      label: "Gateway",
      engineId: "openclaw",
      filePath: path.join(OPENCLAW_HOME, "logs", "gateway.log"),
    },
    {
      key: "hermes-agent",
      label: "Hermes Agent",
      engineId: "hermes",
      filePath: hermesWslDistro ? `${hermesHome.replace(/\\/g, "/")}/logs/agent.log` : path.join(hermesHome, "logs", "agent.log"),
      wslDistro: hermesWslDistro,
    },
    {
      key: "hermes-errors",
      label: "Hermes Errors",
      engineId: "hermes",
      filePath: hermesWslDistro ? `${hermesHome.replace(/\\/g, "/")}/logs/errors.log` : path.join(hermesHome, "logs", "errors.log"),
      wslDistro: hermesWslDistro,
    },
  ];
}

function normalizeTail(rawTail: string | null): number {
  const parsed = Number(rawTail || "");
  return Number.isInteger(parsed) && LOG_TAIL_VALUES.has(parsed) ? parsed : DEFAULT_TAIL;
}

function safeSource(fileKey: string | null): LogSource {
  const sources = logSources();
  const key = (fileKey || "dashboard").trim().toLowerCase();
  return sources.find((source) => source.key === key) || sources[0];
}

function tailTextFile(filePath: string, tail: number) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    return {
      exists: false,
      lines: [] as string[],
      truncated: false,
      totalBytes: 0,
      modifiedAt: null as number | null,
    };
  }

  const stat = fs.statSync(filePath);
  const totalBytes = stat.size;
  const readBytes = Math.min(totalBytes, MAX_READ_BYTES);
  const fd = fs.openSync(filePath, "r");
  try {
    const buffer = Buffer.alloc(readBytes);
    fs.readSync(fd, buffer, 0, readBytes, totalBytes - readBytes);
    const text = buffer.toString("utf-8");
    const lines = text.split(/\r?\n/).filter((line) => line.length > 0).slice(-tail);
    return {
      exists: true,
      lines,
      truncated: totalBytes > readBytes,
      totalBytes,
      modifiedAt: stat.mtimeMs,
    };
  } finally {
    fs.closeSync(fd);
  }
}

function shQuote(value: string): string {
  return `'${value.replace(/'/g, "'\"'\"'")}'`;
}

async function inspectWslLog(source: LogSource, tail: number) {
  if (!source.wslDistro) return tailTextFile(source.filePath, tail);
  const script = [
    "python3",
    "-c",
    shQuote([
      "import json, os, sys",
      `path = ${JSON.stringify(source.filePath)}`,
      `tail = ${tail}`,
      "if not os.path.isfile(path):",
      "    print(json.dumps({'exists': False, 'lines': [], 'truncated': False, 'totalBytes': 0, 'modifiedAt': None}))",
      "    sys.exit(0)",
      "stat = os.stat(path)",
      "with open(path, 'rb') as fh:",
      "    data = fh.read(4 * 1024 * 1024)",
      "text = data.decode('utf-8', 'ignore')",
      "lines = [line for line in text.splitlines() if line]",
      "print(json.dumps({'exists': True, 'lines': lines[-tail:], 'truncated': stat.st_size > len(data), 'totalBytes': stat.st_size, 'modifiedAt': stat.st_mtime * 1000}, ensure_ascii=False))",
    ].join("\n")),
  ].join(" ");
  const invocation = buildWslInvocation(source.wslDistro, "sh", ["-lc", script]);
  const result = await runCommand(invocation.command, invocation.args, 15_000);
  if (!result.ok) {
    return {
      exists: false,
      lines: [] as string[],
      truncated: false,
      totalBytes: 0,
      modifiedAt: null as number | null,
    };
  }
  try {
    return JSON.parse(result.stdout) as ReturnType<typeof tailTextFile>;
  } catch {
    return {
      exists: false,
      lines: [] as string[],
      truncated: false,
      totalBytes: 0,
      modifiedAt: null as number | null,
    };
  }
}

async function sourceExists(source: LogSource): Promise<boolean> {
  if (!source.wslDistro) return fs.existsSync(source.filePath);
  const invocation = buildWslInvocation(source.wslDistro, "test", ["-f", source.filePath]);
  const result = await runCommand(invocation.command, invocation.args, 5_000);
  return result.ok;
}

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const source = safeSource(url.searchParams.get("file"));
  const tail = normalizeTail(url.searchParams.get("tail"));
  const result = await inspectWslLog(source, tail);
  const sources = await Promise.all(logSources().map(async (item) => ({
    key: item.key,
    label: item.label,
    engineId: item.engineId,
    exists: await sourceExists(item),
  })));

  return NextResponse.json({
    file: source.key,
    label: source.label,
    engineId: source.engineId,
    path: source.filePath,
    tail,
    sources,
    ...result,
  });
}
