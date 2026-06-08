import { NextResponse } from "next/server";
import path from "path";
import { OPENCLAW_HOME } from "@/lib/openclaw-paths";
import {
  nativeHermesHome,
  scanGoalRoot,
  scanHermesWslGoals,
  summarizeGoalArtifacts,
  type GoalArtifact,
} from "@/lib/goals-scan";

function localScanRoots() {
  const projectRoot = process.cwd();
  const roots: Array<{ source: "project" | "openclaw" | "hermes"; root: string }> = [
    { source: "project", root: path.join(projectRoot, "prd") },
    { source: "project", root: path.join(projectRoot, "docs") },
    { source: "openclaw", root: OPENCLAW_HOME },
  ];

  if (!process.env.HERMES_WSL_DISTRO) {
    roots.push({ source: "hermes", root: nativeHermesHome() });
  }

  return roots;
}

async function scanHermesGoals(): Promise<GoalArtifact[]> {
  const distro = process.env.HERMES_WSL_DISTRO;
  if (!distro) return [];
  return scanHermesWslGoals({
    distro,
    home: process.env.HERMES_HOME || "~/.hermes",
  });
}

export async function GET() {
  const localArtifacts = localScanRoots().flatMap(({ source, root }) => scanGoalRoot(source, root));
  const hermesWslArtifacts = await scanHermesGoals();
  const artifacts = [...localArtifacts, ...hermesWslArtifacts]
    .sort((a, b) => b.modifiedAt - a.modifiedAt)
    .slice(0, 240);

  return NextResponse.json({
    generatedAt: Date.now(),
    summary: summarizeGoalArtifacts(artifacts),
    artifacts,
  });
}
