"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { EngineTabs } from "@/app/components/engine-tabs";
import { useI18n } from "@/lib/i18n";

type UsageStat = {
  date: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  messageCount: number;
  avgResponseMs: number;
};

type ModelUsage = {
  modelId: string;
  provider: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  messageCount: number;
  avgResponseMs: number;
};

type ProviderUsage = {
  provider: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  messageCount: number;
  modelCount: number;
};

type UsagePayload = {
  generatedAt: number;
  summary: Omit<UsageStat, "date">;
  engines?: Array<{ id: string; label: string; available: boolean; home?: string; warning?: string; capabilities: string[] }>;
  runtimeSummaries?: Array<{
    engineId: string;
    agents: number;
    error?: string;
    summary: Omit<UsageStat, "date">;
  }>;
  runtimeUsage?: Array<{
    engineId: string;
    agents: number;
    error?: string;
    summary: Omit<UsageStat, "date">;
    daily: UsageStat[];
    weekly: UsageStat[];
    monthly: UsageStat[];
  }>;
  daily: UsageStat[];
  weekly: UsageStat[];
  monthly: UsageStat[];
  models: ModelUsage[];
  providers: ProviderUsage[];
};

type RangeKey = "daily" | "weekly" | "monthly";

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n || 0);
}

function formatMs(ms: number): string {
  if (!ms) return "-";
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function MiniBars({ data }: { data: UsageStat[] }) {
  const recent = data.slice(-14);
  const max = Math.max(1, ...recent.map((item) => item.totalTokens || item.inputTokens + item.outputTokens));
  return (
    <div className="flex h-40 items-end gap-2 overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3">
      {recent.length === 0 ? (
        <div className="flex h-full flex-1 items-center justify-center text-sm text-[var(--text-muted)]">No data</div>
      ) : recent.map((item) => {
        const total = item.totalTokens || item.inputTokens + item.outputTokens;
        const height = Math.max(4, Math.round((total / max) * 120));
        return (
          <div key={item.date} className="flex min-w-8 flex-col items-center gap-2">
            <div className="flex h-[120px] items-end">
              <div
                className="w-5 rounded-t bg-[var(--accent)]/80"
                style={{ height }}
                title={`${item.date}: ${formatTokens(total)}`}
              />
            </div>
            <div className="max-w-12 rotate-[-30deg] truncate text-[10px] text-[var(--text-muted)]">{item.date}</div>
          </div>
        );
      })}
    </div>
  );
}

export default function UsagePage() {
  const { t } = useI18n();
  const [data, setData] = useState<UsagePayload | null>(null);
  const [range, setRange] = useState<RangeKey>("daily");
  const [engineFilter, setEngineFilter] = useState<string>("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/usage", { cache: "no-store" });
      const payload = await res.json();
      if (!res.ok || payload?.error) throw new Error(payload?.error || `HTTP ${res.status}`);
      setData(payload);
    } catch (err: any) {
      setError(err?.message || "Failed to load usage");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const selectedRuntime = engineFilter !== "all" ? data?.runtimeUsage?.find((entry) => entry.engineId === engineFilter) : null;
  const current = selectedRuntime ? selectedRuntime[range] : data ? data[range] : [];
  const selectedSummary = selectedRuntime?.summary || data?.summary;

  return (
    <main className="min-h-screen p-4 md:p-8 max-w-6xl mx-auto">
      <div className="mb-6 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-2xl font-bold">{t("usage.title")}</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">{t("usage.subtitle")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => void load()}
            disabled={loading}
            className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--bg)] transition hover:opacity-90 disabled:opacity-60"
          >
            {loading ? t("common.loading") : t("usage.refresh")}
          </button>
          <Link
            href="/models"
            className="rounded-lg border border-[var(--border)] bg-[var(--card)] px-4 py-2 text-sm transition hover:border-[var(--accent)]"
          >
            {t("nav.models")}
          </Link>
        </div>
      </div>

      {error && (
        <div className="mb-6 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">
          {t("common.loadError")}: {error}
        </div>
      )}

      {!data && loading ? (
        <div className="flex min-h-[18rem] items-center justify-center text-sm text-[var(--text-muted)]">{t("common.loading")}</div>
      ) : data ? (
        <>
          <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
              <div className="text-xs text-[var(--text-muted)]">{t("usage.totalTokens")}</div>
              <div className="mt-2 text-2xl font-bold text-[var(--text)]">{formatTokens(selectedSummary?.totalTokens || 0)}</div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
              <div className="text-xs text-[var(--text-muted)]">{t("usage.inputOutput")}</div>
              <div className="mt-2 text-lg font-bold text-cyan-300">{formatTokens(selectedSummary?.inputTokens || 0)} / {formatTokens(selectedSummary?.outputTokens || 0)}</div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
              <div className="text-xs text-[var(--text-muted)]">{t("usage.messages")}</div>
              <div className="mt-2 text-2xl font-bold text-emerald-300">{selectedSummary?.messageCount || 0}</div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
              <div className="text-xs text-[var(--text-muted)]">{t("usage.avgResponse")}</div>
              <div className="mt-2 text-2xl font-bold text-amber-300">{formatMs(selectedSummary?.avgResponseMs || 0)}</div>
            </div>
          </div>

          {data.runtimeUsage && data.runtimeUsage.length > 0 && (
            <section className="mb-6 rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
              <EngineTabs value={engineFilter as "all" | "openclaw" | "hermes"} onChange={setEngineFilter} includeAll />
              {selectedRuntime?.error && <div className="mt-3 text-xs text-amber-300">{selectedRuntime.error}</div>}
            </section>
          )}

          {data.runtimeSummaries && data.runtimeSummaries.length > 0 && (
            <section className="mb-6 rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
              <h2 className="text-sm font-semibold text-[var(--text)]">Runtime usage</h2>
              <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
                {data.runtimeSummaries.map((runtime) => (
                  <div key={runtime.engineId} className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="font-semibold text-[var(--text)]">{runtime.engineId}</div>
                        <div className="mt-1 text-xs text-[var(--text-muted)]">{runtime.agents} agents</div>
                      </div>
                      <div className="font-mono text-sm text-[var(--accent)]">{formatTokens(runtime.summary.totalTokens)}</div>
                    </div>
                    {runtime.error ? (
                      <div className="mt-3 break-all text-xs text-amber-300">{runtime.error}</div>
                    ) : (
                      <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                        <div>
                          <div className="text-[var(--text-muted)]">Input</div>
                          <div className="font-mono text-cyan-300">{formatTokens(runtime.summary.inputTokens)}</div>
                        </div>
                        <div>
                          <div className="text-[var(--text-muted)]">Output</div>
                          <div className="font-mono text-emerald-300">{formatTokens(runtime.summary.outputTokens)}</div>
                        </div>
                        <div>
                          <div className="text-[var(--text-muted)]">Messages</div>
                          <div className="font-mono text-[var(--text)]">{runtime.summary.messageCount}</div>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="mb-6 rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
            <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <h2 className="text-sm font-semibold text-[var(--text)]">{t("usage.trend")}</h2>
              <div className="inline-flex overflow-hidden rounded-lg border border-[var(--border)]">
                {(["daily", "weekly", "monthly"] as RangeKey[]).map((key) => (
                  <button
                    key={key}
                    onClick={() => setRange(key)}
                    className={`px-3 py-2 text-xs transition ${range === key ? "bg-[var(--accent)] text-[var(--bg)]" : "bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)]"}`}
                  >
                    {t(`range.${key}`)}
                  </button>
                ))}
              </div>
            </div>
            <MiniBars data={current} />
          </section>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
              <h2 className="mb-4 text-sm font-semibold text-[var(--text)]">{t("usage.providerBreakdown")}</h2>
              <div className="space-y-3">
                {data.providers.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-[var(--border)] bg-[var(--bg)] p-6 text-center text-sm text-[var(--text-muted)]">{t("common.noData")}</div>
                ) : data.providers.map((provider) => (
                  <div key={provider.provider} className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <div className="font-semibold text-[var(--text)]">{provider.provider}</div>
                        <div className="mt-1 text-xs text-[var(--text-muted)]">{provider.modelCount} models / {provider.messageCount} messages</div>
                      </div>
                      <div className="font-mono text-sm text-[var(--accent)]">{formatTokens(provider.totalTokens)}</div>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
              <h2 className="mb-4 text-sm font-semibold text-[var(--text)]">{t("usage.modelRanking")}</h2>
              <div className="space-y-3">
                {data.models.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-[var(--border)] bg-[var(--bg)] p-6 text-center text-sm text-[var(--text-muted)]">{t("common.noData")}</div>
                ) : data.models.slice(0, 10).map((model) => (
                  <div key={`${model.provider}/${model.modelId}`} className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="truncate font-mono text-xs text-[var(--accent)]">{model.provider}/{model.modelId}</div>
                        <div className="mt-1 text-xs text-[var(--text-muted)]">{model.messageCount} messages / {formatMs(model.avgResponseMs)}</div>
                      </div>
                      <div className="font-mono text-sm text-[var(--text)]">{formatTokens(model.totalTokens)}</div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </>
      ) : null}
    </main>
  );
}
