import fs from "fs";
import path from "path";

export type PathState = {
  path: string;
  exists: boolean;
  type: string;
  modifiedAt: number | null;
};

export type EnginePathStates = {
  openclaw: {
    home: PathState;
    config: PathState;
  };
  hermes: {
    home: PathState;
    config: PathState;
  };
};

export function pathState(target: string): PathState {
  try {
    const stat = fs.statSync(target);
    return {
      path: target,
      exists: true,
      type: stat.isDirectory() ? "directory" : stat.isFile() ? "file" : "other",
      modifiedAt: stat.mtimeMs,
    };
  } catch {
    return {
      path: target,
      exists: false,
      type: "missing",
      modifiedAt: null,
    };
  }
}

export function buildEnginePathStates(options: { openclawHome: string; hermesHome: string }): EnginePathStates {
  return {
    openclaw: {
      home: pathState(options.openclawHome),
      config: pathState(path.join(options.openclawHome, "openclaw.json")),
    },
    hermes: {
      home: pathState(options.hermesHome),
      config: pathState(path.join(options.hermesHome, "config.yaml")),
    },
  };
}
