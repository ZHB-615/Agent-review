import type { EngineAdapter, EngineDescriptor } from "@/lib/engines";

export type EngineMatrixCase = "openclaw-only" | "hermes-only" | "both" | "none";

export interface EngineMatrixResult {
  available: string[];
  unavailable: string[];
  caseName: EngineMatrixCase;
}

export async function evaluateEngineMatrix(adapters: EngineAdapter[]): Promise<EngineMatrixResult> {
  const descriptors: EngineDescriptor[] = await Promise.all(adapters.map((adapter) => adapter.describe()));
  const available = descriptors.filter((descriptor) => descriptor.available).map((descriptor) => descriptor.id);
  const unavailable = descriptors.filter((descriptor) => !descriptor.available).map((descriptor) => descriptor.id);
  const hasOpenClaw = available.includes("openclaw");
  const hasHermes = available.includes("hermes");
  return {
    available,
    unavailable,
    caseName: hasOpenClaw && hasHermes
      ? "both"
      : hasOpenClaw
        ? "openclaw-only"
        : hasHermes
          ? "hermes-only"
          : "none",
  };
}
