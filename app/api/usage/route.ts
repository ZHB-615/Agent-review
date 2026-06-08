import { NextResponse } from "next/server";
import { GET as getStatsAll } from "@/app/api/stats-all/route";
import { GET as getStatsModels } from "@/app/api/stats-models/route";
import { listEngineAdapters } from "@/lib/engines";
import { buildRuntimeUsageEntry, sumUsageStats, type EngineUsageSeries } from "@/lib/usage-contract";

type DayStat = {
  date: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  messageCount: number;
  avgResponseMs: number;
};

type ModelStat = {
  modelId: string;
  provider: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  messageCount: number;
  avgResponseMs: number;
};

function providerBreakdown(models: ModelStat[]) {
  const map: Record<string, { provider: string; inputTokens: number; outputTokens: number; totalTokens: number; messageCount: number; modelCount: number }> = {};
  for (const model of models) {
    const key = model.provider || "unknown";
    if (!map[key]) {
      map[key] = { provider: key, inputTokens: 0, outputTokens: 0, totalTokens: 0, messageCount: 0, modelCount: 0 };
    }
    map[key].inputTokens += model.inputTokens || 0;
    map[key].outputTokens += model.outputTokens || 0;
    map[key].totalTokens += model.totalTokens || (model.inputTokens || 0) + (model.outputTokens || 0);
    map[key].messageCount += model.messageCount || 0;
    map[key].modelCount += 1;
  }
  return Object.values(map).sort((a, b) => b.totalTokens - a.totalTokens);
}

export async function GET() {
  try {
    const openclawStatsReq = new Request("http://localhost/api/stats-all?engine=openclaw");
    const openclawModelsReq = new Request("http://localhost/api/stats-models?engine=openclaw");
    const [statsRes, modelsRes] = await Promise.all([getStatsAll(openclawStatsReq), getStatsModels(openclawModelsReq)]);
    const [statsPayload, modelsPayload] = await Promise.all([statsRes.json(), modelsRes.json()]);
    if (statsPayload?.error) throw new Error(statsPayload.error);
    if (modelsPayload?.error) throw new Error(modelsPayload.error);

    const daily = Array.isArray(statsPayload.daily) ? statsPayload.daily as DayStat[] : [];
    const weekly = Array.isArray(statsPayload.weekly) ? statsPayload.weekly as DayStat[] : [];
    const monthly = Array.isArray(statsPayload.monthly) ? statsPayload.monthly as DayStat[] : [];
    const models = Array.isArray(modelsPayload.models) ? modelsPayload.models as ModelStat[] : [];
    const summary = sumUsageStats(daily);
    const providers = providerBreakdown(models);
    const engineAdapters = listEngineAdapters();
    const engines = await Promise.all(engineAdapters.map((adapter) => adapter.describe()));
    const runtimeUsage = await Promise.all(engineAdapters.map(async (adapter) => {
      try {
        const agents = await adapter.getAgents();
        const stats = await Promise.all(agents.map((agent) => adapter.getStats(agent.agentId).catch(() => ({ daily: [], weekly: [], monthly: [] }))));
        return buildRuntimeUsageEntry(adapter.id, agents.length, stats as EngineUsageSeries[]);
      } catch (err: any) {
        return buildRuntimeUsageEntry(adapter.id, 0, [], err?.message || "Failed to load engine usage");
      }
    }));
    const runtimeSummaries = runtimeUsage.map(({ daily: _daily, weekly: _weekly, monthly: _monthly, ...summaryEntry }) => summaryEntry);

    return NextResponse.json({
      generatedAt: Date.now(),
      summary,
      engines,
      runtimeSummaries,
      runtimeUsage,
      daily,
      weekly,
      monthly,
      models: models.slice(0, 25),
      providers,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || "Failed to load usage" }, { status: 500 });
  }
}
