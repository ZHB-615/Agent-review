import fs from "fs";
import path from "path";
import type { EngineId } from "./engines/types";

export type EngineUpdateEntry = {
  engineId: EngineId;
  label: string;
  home: string;
  configPath: string;
  configModifiedAt: number | null;
  version: string | null;
};

function fileMtime(filePath: string): number | null {
  try {
    return fs.statSync(filePath).mtimeMs;
  } catch {
    return null;
  }
}

export function buildEngineUpdateEntries(options: {
  openclawHome: string;
  hermesHome: string;
  openclawVersion?: string | null;
  hermesVersion?: string | null;
}): EngineUpdateEntry[] {
  return [
    {
      engineId: "openclaw",
      label: "OpenClaw",
      home: options.openclawHome,
      configPath: path.join(options.openclawHome, "openclaw.json"),
      configModifiedAt: fileMtime(path.join(options.openclawHome, "openclaw.json")),
      version: options.openclawVersion || null,
    },
    {
      engineId: "hermes",
      label: "Hermes",
      home: options.hermesHome,
      configPath: path.join(options.hermesHome, "config.yaml"),
      configModifiedAt: fileMtime(path.join(options.hermesHome, "config.yaml")),
      version: options.hermesVersion || null,
    },
  ];
}
