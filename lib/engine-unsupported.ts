import type { EngineId } from "./engines/types";

export function unsupportedEnginePayload<T extends Record<string, unknown>>(
  engineId: EngineId,
  feature: string,
  reason: string,
  emptyShape: T
): T & { engineId: EngineId; feature: string; unsupported: true; reason: string } {
  return {
    ...emptyShape,
    engineId,
    feature,
    unsupported: true,
    reason,
  };
}
