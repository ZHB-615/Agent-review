import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import os from "os";
import { execFile } from "child_process";
import { promisify } from "util";
import { OPENCLAW_CONFIG_PATH, OPENCLAW_HOME, getOpenclawPackageCandidates } from "@/lib/openclaw-paths";
import { getGatewayHealthSnapshot } from "@/app/api/gateway-health/route";
import { readJsonFileSync } from "@/lib/json";
import { buildEngineUpdateEntries } from "@/lib/updates-contract";

const execFileAsync = promisify(execFile);

async function git(args: string[], cwd: string, timeout = 5000): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync("git", args, { cwd, timeout });
    return stdout.trim() || null;
  } catch {
    return null;
  }
}

async function commandVersion(command: string, args: string[] = ["--version"]): Promise<string | null> {
  try {
    const { stdout, stderr } = await execFileAsync(command, args, { timeout: 5000, env: { ...process.env, FORCE_COLOR: "0" } });
    return (stdout || stderr || "").trim() || null;
  } catch {
    return null;
  }
}

async function gitSnapshot(cwd: string) {
  const isRepo = fs.existsSync(path.join(cwd, ".git"));
  if (!isRepo) return { isRepo, version: null, branch: null, commit: null, dirty: false };
  const [version, branch, commit, status] = await Promise.all([
    git(["describe", "--tags", "--always"], cwd),
    git(["rev-parse", "--abbrev-ref", "HEAD"], cwd),
    git(["rev-parse", "--short", "HEAD"], cwd),
    git(["status", "--porcelain"], cwd),
  ]);
  return { isRepo, version, branch, commit, dirty: Boolean(status) };
}

function fileMtime(filePath: string): number | null {
  try {
    return fs.statSync(filePath).mtimeMs;
  } catch {
    return null;
  }
}

function packageVersion(filePath: string): string | null {
  try {
    return readJsonFileSync<any>(filePath).version || null;
  } catch {
    return null;
  }
}

function findOpenclawPackage() {
  for (const candidate of getOpenclawPackageCandidates()) {
    const packageJson = path.join(candidate, "package.json");
    if (!fs.existsSync(packageJson)) continue;
    return {
      path: candidate,
      packageJson,
      version: packageVersion(packageJson),
      modifiedAt: fileMtime(packageJson),
    };
  }
  return null;
}

export async function GET() {
  const projectRoot = process.cwd();
  const [gitInfo, gateway] = await Promise.all([
    gitSnapshot(projectRoot),
    getGatewayHealthSnapshot(),
  ]);
  const dashboardPackage = path.join(projectRoot, "package.json");
  const lockFile = path.join(projectRoot, "package-lock.json");
  const nextBuild = path.join(projectRoot, ".next", "BUILD_ID");
  const openclawPackage = findOpenclawPackage();
  const hermesHome = process.env.HERMES_HOME || path.join(os.homedir(), ".hermes");
  const hermesVersion = await commandVersion(process.env.HERMES_BIN || "hermes");
  const engines = buildEngineUpdateEntries({
    openclawHome: OPENCLAW_HOME,
    hermesHome,
    openclawVersion: gateway.openclawVersion || openclawPackage?.version || null,
    hermesVersion,
  });

  return NextResponse.json({
    checkedAt: Date.now(),
    dashboard: {
      root: projectRoot,
      packageVersion: packageVersion(dashboardPackage),
      packageModifiedAt: fileMtime(dashboardPackage),
      lockModifiedAt: fileMtime(lockFile),
      buildModifiedAt: fileMtime(nextBuild),
      git: gitInfo,
    },
    openclaw: {
      home: OPENCLAW_HOME,
      configPath: OPENCLAW_CONFIG_PATH,
      configModifiedAt: fileMtime(OPENCLAW_CONFIG_PATH),
      cliVersion: gateway.openclawVersion || null,
      package: openclawPackage,
      gateway: {
        ok: gateway.ok,
        status: gateway.status,
        responseMs: gateway.responseMs,
        checkedAt: gateway.checkedAt,
      },
    },
    hermes: {
      home: hermesHome,
      configPath: path.join(hermesHome, "config.yaml"),
      configModifiedAt: fileMtime(path.join(hermesHome, "config.yaml")),
      cliVersion: hermesVersion,
    },
    engines,
  });
}
