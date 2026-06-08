import type { EngineId } from "./engines/types";

export type UsageStat = {
  date: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  messageCount: number;
  avgResponseMs: number;
};

export type EngineUsageSeries = {
  daily: UsageStat[];
  weekly: UsageStat[];
  monthly: UsageStat[];
};

export type RuntimeUsageEntry = EngineUsageSeries & {
  engineId: EngineId;
  agents: number;
  summary: Omit<UsageStat, "date">;
  error?: string;
};

export function sumUsageStats(days: UsageStat[]): Omit<UsageStat, "date"> {
  const totals = days.reduce(
    (acc, day) => {
      acc.inputTokens += day.inputTokens || 0;
      acc.outputTokens += day.outputTokens || 0;
      acc.totalTokens += day.totalTokens || (day.inputTokens || 0) + (day.outputTokens || 0);
      acc.messageCount += day.messageCount || 0;
      if (day.avgResponseMs > 0) {
        acc.responseSum += day.avgResponseMs * Math.max(1, day.messageCount || 1);
        acc.responseWeight += Math.max(1, day.messageCount || 1);
      }
      return acc;
    },
    { inputTokens: 0, outputTokens: 0, totalTokens: 0, messageCount: 0, responseSum: 0, responseWeight: 0 }
  );

  return {
    inputTokens: totals.inputTokens,
    outputTokens: totals.outputTokens,
    totalTokens: totals.totalTokens,
    messageCount: totals.messageCount,
    avgResponseMs: totals.responseWeight > 0 ? Math.round(totals.responseSum / totals.responseWeight) : 0,
  };
}

function mergeSeries(series: UsageStat[][]): UsageStat[] {
  const map: Record<string, UsageStat & { responseSum: number; responseWeight: number }> = {};
  for (const stats of series) {
    for (const stat of stats) {
      if (!map[stat.date]) {
        map[stat.date] = { date: stat.date, inputTokens: 0, outputTokens: 0, totalTokens: 0, messageCount: 0, avgResponseMs: 0, responseSum: 0, responseWeight: 0 };
      }
      const entry = map[stat.date];
      entry.inputTokens += stat.inputTokens || 0;
      entry.outputTokens += stat.outputTokens || 0;
      entry.totalTokens += stat.totalTokens || (stat.inputTokens || 0) + (stat.outputTokens || 0);
      entry.messageCount += stat.messageCount || 0;
      if (stat.avgResponseMs > 0) {
        const weight = Math.max(1, stat.messageCount || 1);
        entry.responseSum += stat.avgResponseMs * weight;
        entry.responseWeight += weight;
      }
    }
  }
  return Object.values(map)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(({ responseSum, responseWeight, ...rest }) => ({
      ...rest,
      avgResponseMs: responseWeight > 0 ? Math.round(responseSum / responseWeight) : 0,
    }));
}

export function buildRuntimeUsageEntry(engineId: EngineId, agents: number, stats: EngineUsageSeries[], error?: string): RuntimeUsageEntry {
  const daily = mergeSeries(stats.map((item) => item.daily));
  const weekly = mergeSeries(stats.map((item) => item.weekly));
  const monthly = mergeSeries(stats.map((item) => item.monthly));
  return {
    engineId,
    agents,
    summary: sumUsageStats(daily),
    daily,
    weekly,
    monthly,
    ...(error && { error }),
  };
}
