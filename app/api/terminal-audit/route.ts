import { NextResponse } from "next/server";
import os from "os";
import path from "path";
import { execFile } from "child_process";
import { promisify } from "util";
import { OPENCLAW_HOME } from "@/lib/openclaw-paths";
import { buildEnginePathStates } from "@/lib/terminal-audit-contract";

const execFileAsync = promisify(execFile);
const COMMANDS = [
  { id: "node", bin: "node", args: ["--version"], required: true },
  { id: "npm", bin: "npm", args: ["--version"], required: true },
  { id: "npx", bin: "npx", args: ["--version"], required: true },
  { id: "git", bin: "git", args: ["--version"], required: true },
  { id: "openclaw", bin: "openclaw", args: ["--version"], required: false },
  { id: "hermes", bin: process.env.HERMES_BIN || "hermes", args: ["--version"], required: false },
];

type ToolStatus = {
  id: string;
  bin: string;
  required: boolean;
  ok: boolean;
  output: string;
  error?: string;
};

async function probeCommand(command: typeof COMMANDS[number]): Promise<ToolStatus> {
  try {
    const { stdout, stderr } = await execFileAsync(command.bin, command.args, {
      timeout: 5000,
      windowsHide: true,
      env: { ...process.env, FORCE_COLOR: "0" },
    });
    return {
      id: command.id,
      bin: command.bin,
      required: command.required,
      ok: true,
      output: (stdout || stderr || "").trim(),
    };
  } catch (err: any) {
    return {
      id: command.id,
      bin: command.bin,
      required: command.required,
      ok: false,
      output: "",
      error: err?.message || "command failed",
    };
  }
}

export async function GET() {
  const tools = await Promise.all(COMMANDS.map(probeCommand));
  const requiredMissing = tools.filter((tool) => tool.required && !tool.ok).length;
  const optionalMissing = tools.filter((tool) => !tool.required && !tool.ok).length;
  const envPaths = (process.env.PATH || "").split(process.platform === "win32" ? ";" : ":").filter(Boolean);
  const hermesHome = process.env.HERMES_HOME || path.join(os.homedir(), ".hermes");
  const engines = buildEnginePathStates({ openclawHome: OPENCLAW_HOME, hermesHome });

  return NextResponse.json({
    checkedAt: Date.now(),
    summary: {
      tools: tools.length,
      ok: tools.filter((tool) => tool.ok).length,
      requiredMissing,
      optionalMissing,
      platform: process.platform,
      nodeVersion: process.version,
    },
    cwd: process.cwd(),
    shell: process.env.SHELL || process.env.ComSpec || "",
    pathEntries: envPaths.slice(0, 24),
    openclaw: engines.openclaw,
    hermes: engines.hermes,
    engines,
    tools,
  });
}
