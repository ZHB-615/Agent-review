import { HermesEngineAdapter } from "./hermes";
import { OpenClawEngineAdapter } from "./openclaw";
import { normalizeEngineId, type EngineAdapter } from "./types";

export function listEngineAdapters(): EngineAdapter[] {
  return [
    new OpenClawEngineAdapter(),
    new HermesEngineAdapter(),
  ];
}

export function getEngineAdapter(engine: unknown): EngineAdapter {
  const engineId = normalizeEngineId(engine);
  return engineId === "hermes" ? new HermesEngineAdapter() : new OpenClawEngineAdapter();
}

export * from "./types";
