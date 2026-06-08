"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useI18n } from "@/lib/i18n";

interface Model {
  id: string;
  name: string;
  contextWindow: number;
  maxTokens: number;
  reasoning: boolean;
  input: string[];
}

interface Provider {
  engineId?: string;
  id: string;
  api: string;
  accessMode?: "api_key" | "auth";
  models: Model[];
  usedBy: { id: string; emoji: string; name: string }[];
}

interface ModelStat {
  modelId: string;
  provider: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  messageCount: number;
  avgResponseMs: number;
}

interface ConfigData {
  providers: Provider[];
  runtimeProviders?: Provider[];
  defaults: { model: string; fallbacks: string[] };
}

interface TestResult {
  ok: boolean;
  text?: string;
  error?: string;
  elapsed: number;
  model?: string;
}

// 格式化数字
function formatNum(n: number) {
  if (n >= 1000) return `${(n / 1000).toFixed(0)}K`;
  return String(n);
}

function formatTokens(n: number): string {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + "M";
  if (n >= 1_000) return (n / 1_000).toFixed(1) + "k";
  return String(n);
}

function formatMs(ms: number): string {
  if (!ms) return "-";
  if (ms < 1000) return ms + "ms";
  return (ms / 1000).toFixed(1) + "s";
}

export default function ModelsPage() {
  const { t } = useI18n();
  const [data, setData] = useState<ConfigData | null>(null);
  const [modelStats, setModelStats] = useState<Record<string, ModelStat>>({});
  const [error, setError] = useState<string | null>(null);
  const [testing, setTesting] = useState<Record<string, boolean>>({});
  const [testResults, setTestResults] = useState<Record<string, TestResult>>({});
  const [testingAll, setTestingAll] = useState(false);
  const [testAllSummary, setTestAllSummary] = useState<{ total: number; done: number; ok: number; failed: number } | null>(null);
  const [testAllStartedAt, setTestAllStartedAt] = useState<number | null>(null);

  const testModel = async (providerId: string, modelId: string, engineId = "openclaw") => {
    const key = `${engineId}:${providerId}/${modelId}`;
    setTesting((prev) => ({ ...prev, [key]: true }));
    setTestResults((prev) => { const n = { ...prev }; delete n[key]; return n; });
    try {
      const resp = await fetch("/api/test-model", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ engine: engineId, provider: providerId, modelId }),
      });
      const result = await resp.json();
      setTestResults((prev) => ({ ...prev, [key]: result }));
    } catch (err: any) {
      setTestResults((prev) => ({ ...prev, [key]: { ok: false, error: err.message, elapsed: 0 } }));
    } finally {
      setTesting((prev) => ({ ...prev, [key]: false }));
    }
  };

  const testAllModels = async () => {
    if (!data) return;
    if (testingAll || Object.values(testing).some(Boolean)) return;
    const modelTargets: Array<{ engineId: string; providerId: string; modelId: string; key: string }> = [];
    const seen = new Set<string>();

    const providers = data.runtimeProviders?.length ? data.runtimeProviders : data.providers;
    for (const p of providers) {
      const modelIds = p.models.length > 0
        ? Array.from(new Set(p.models.map((m) => m.id)))
        : Array.from(new Set(Object.values(modelStats).filter(s => s.provider === p.id).map((s) => s.modelId)));
      for (const modelId of modelIds) {
        const engineId = p.engineId || "openclaw";
        const key = `${engineId}:${p.id}/${modelId}`;
        if (seen.has(key)) continue;
        seen.add(key);
        modelTargets.push({ engineId, providerId: p.id, modelId, key });
      }
    }

    if (modelTargets.length === 0) {
      setTestAllSummary({ total: 0, done: 0, ok: 0, failed: 0 });
      return;
    }

    setTestingAll(true);
    setTestAllStartedAt(Date.now());
    setTestAllSummary({ total: modelTargets.length, done: 0, ok: 0, failed: 0 });

    setTesting((prev) => {
      const next = { ...prev };
      for (const t of modelTargets) next[t.key] = true;
      return next;
    });
    setTestResults((prev) => {
      const next = { ...prev };
      for (const t of modelTargets) delete next[t.key];
      return next;
    });

    try {
      await Promise.all(
        modelTargets.map(async ({ engineId, providerId, modelId, key }) => {
        try {
          const resp = await fetch("/api/test-model", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ engine: engineId, provider: providerId, modelId }),
          });
          const result = await resp.json();
          setTestResults((prev) => ({ ...prev, [key]: result }));
          setTestAllSummary((prev) => prev
            ? {
                total: prev.total,
                done: prev.done + 1,
                ok: prev.ok + (result.ok ? 1 : 0),
                failed: prev.failed + (result.ok ? 0 : 1),
              }
            : prev
          );
        } catch (err: any) {
          setTestResults((prev) => ({ ...prev, [key]: { ok: false, error: err.message, elapsed: 0 } }));
          setTestAllSummary((prev) => prev
            ? { total: prev.total, done: prev.done + 1, ok: prev.ok, failed: prev.failed + 1 }
            : prev
          );
        } finally {
          setTesting((prev) => ({ ...prev, [key]: false }));
        }
        })
      );
    } finally {
      setTestingAll(false);
    }
  };

  // 首次加载 - 从 localStorage 恢复测试状态
  useEffect(() => {
    Promise.all([
      fetch("/api/config").then((r) => r.json()),
      fetch("/api/stats-models?engine=openclaw").then((r) => r.json()),
    ])
      .then(([configData, statsData]) => {
        if (configData.error) setError(configData.error);
        else setData(configData);
        if (!statsData.error && statsData.models) {
          const map: Record<string, ModelStat> = {};
          for (const m of statsData.models) {
            map[`openclaw:${m.provider}/${m.modelId}`] = m;
            map[`${m.provider}/${m.modelId}`] = m;
          }
          setModelStats(map);
        }
      })
      .catch((e) => setError(e.message));

    // 从 localStorage 恢复测试结果
    const savedTestResults = localStorage.getItem('modelTestResults');
    if (savedTestResults) {
      try {
        setTestResults(JSON.parse(savedTestResults));
      } catch (e) {
        console.error('Failed to parse modelTestResults from localStorage', e);
      }
    }
  }, []);

  // 保存测试结果到 localStorage
  useEffect(() => {
    if (Object.keys(testResults).length > 0) {
      localStorage.setItem('modelTestResults', JSON.stringify(testResults));
    }
  }, [testResults]);

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <p className="text-red-400">{t("common.loadError")}: {error}</p>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <p className="text-[var(--text-muted)]">{t("common.loading")}</p>
      </div>
    );
  }

  return (
    <main className="min-h-screen p-4 md:p-8 max-w-6xl mx-auto">
      <div className="flex flex-col gap-3 mb-6 md:mb-8 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            {t("models.title")}
          </h1>
          <p className="text-[var(--text-muted)] text-sm mt-1">
            {t("models.totalPrefix")} {(data.runtimeProviders?.length ? data.runtimeProviders : data.providers).length} {t("models.providerCount")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={testAllModels}
            disabled={testingAll || Object.values(testing).some(Boolean)}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition ${
              testingAll || Object.values(testing).some(Boolean)
                ? "bg-gray-500/20 text-gray-400 cursor-wait"
                : "bg-[var(--accent)] text-[var(--bg)] hover:opacity-90 cursor-pointer"
            }`}
          >
            {testingAll ? `${t("models.testingAll")} ${testAllSummary ? `${testAllSummary.done}/${testAllSummary.total}` : ""}` : t("models.testAll")}
          </button>
          {testAllSummary && !testingAll && (
            <span className={`text-xs ${testAllSummary.failed > 0 ? "text-red-400" : "text-green-400"}`}>
              {testAllSummary.total === 0
                ? t("common.noData")
                : `完成 ${testAllSummary.done}/${testAllSummary.total}，成功 ${testAllSummary.ok}，失败 ${testAllSummary.failed}`}
            </span>
          )}
          <Link
            href="/"
            className="px-4 py-2 rounded-lg bg-[var(--card)] border border-[var(--border)] text-sm font-medium hover:border-[var(--accent)] transition"
          >
            {t("common.backOverview")}
          </Link>
        </div>
      </div>

      {(testingAll || testAllSummary) && (
        <div className={`mb-4 rounded-xl border p-3 text-sm ${
          testingAll
            ? "border-[var(--accent)]/40 bg-[var(--accent)]/10 text-[var(--text)]"
            : testAllSummary && testAllSummary.failed > 0
              ? "border-red-500/30 bg-red-500/10 text-red-200"
              : "border-green-500/30 bg-green-500/10 text-green-200"
        }`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="font-medium">
              {testingAll
                ? `正在测试全部模型：${testAllSummary?.done ?? 0}/${testAllSummary?.total ?? 0}`
                : testAllSummary?.total === 0
                  ? "没有可测试模型"
                  : `测试完成：${testAllSummary?.done ?? 0}/${testAllSummary?.total ?? 0}，成功 ${testAllSummary?.ok ?? 0}，失败 ${testAllSummary?.failed ?? 0}`}
            </div>
            {testAllStartedAt && (
              <div className="text-xs opacity-75">
                开始时间：{new Date(testAllStartedAt).toLocaleTimeString()}
              </div>
            )}
          </div>
          {testAllSummary && testAllSummary.total > 0 && (
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-black/25">
              <div
                className={`h-full rounded-full transition-all ${testingAll ? "bg-[var(--accent)]" : testAllSummary.failed > 0 ? "bg-red-400" : "bg-green-400"}`}
                style={{ width: `${Math.max(4, Math.round((testAllSummary.done / testAllSummary.total) * 100))}%` }}
              />
            </div>
          )}
        </div>
      )}

      {/* 主模型和 Fallback 模型 */}
      <div className="mb-6 p-4 rounded-xl border border-[var(--border)] bg-[var(--card)] flex flex-wrap items-center gap-4">
        <div className="flex items-center gap-2">
          <span className="text-xs text-[var(--text-muted)]">{t("models.defaultModel")}:</span>
          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border bg-green-500/20 text-green-300 border-green-500/30">
            🧠 {data.defaults.model}
          </span>
        </div>
        {data.defaults.fallbacks.length > 0 && (
          <div className="flex items-center gap-2">
            <span className="text-xs text-[var(--text-muted)]">{t("models.fallbackModels")}:</span>
            {data.defaults.fallbacks.map((f, i) => (
              <span key={i} className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border bg-yellow-500/20 text-yellow-300 border-yellow-500/30">
                🔄 {f}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="space-y-6">
        {(data.runtimeProviders?.length ? data.runtimeProviders : data.providers).map((provider) => {
          const engineId = provider.engineId || "openclaw";
          const providerKey = `${engineId}:${provider.id}`;
          return (
          <div
            key={providerKey}
            className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-5"
          >
            <div className="flex flex-col gap-3 mb-4 md:flex-row md:items-center md:justify-between">
              <div>
                <h2 className="text-lg font-semibold">{engineId} / {provider.id}</h2>
                <span className="text-xs text-[var(--text-muted)]">
                  API: {provider.api}
                </span>
              </div>
              {provider.usedBy.length > 0 && (
                <div className="flex items-center gap-1">
                  <span className="text-xs text-[var(--text-muted)] mr-1">{t("agent.inUse")}</span>
                  {provider.usedBy.map((a) => (
                    <span key={a.id} title={a.id} className="px-2 py-0.5 rounded-full bg-[var(--bg)] text-xs font-medium">
                      {a.emoji} {a.name || a.id}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {provider.models.length > 0 ? (
              <div>
                {(() => {
                  const hasDetail = provider.models.some((m: any) => m.contextWindow || m.maxTokens);
                  return (
                <>
                <div className="md:hidden space-y-2">
                  {provider.models.map((m) => {
                    const stat = modelStats[`${providerKey}/${m.id}`] || modelStats[`${provider.id}/${m.id}`];
                    const testKey = `${providerKey}/${m.id}`;
                    const isTesting = testing[testKey];
                    const result = testResults[testKey];
                    return (
                      <div key={m.id} className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-mono text-xs text-[var(--accent)] truncate">{m.id}</div>
                            <div className="text-sm text-[var(--text)] truncate">{m.name || "-"}</div>
                          </div>
                          <span className="shrink-0 px-1.5 py-0.5 rounded bg-[var(--card)] text-[10px] border border-[var(--border)]">
                            {provider.accessMode === "auth" ? t("models.accessModeAuth") : t("models.accessModeApiKey")}
                          </span>
                        </div>
                        <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
                          <div className="rounded border border-[var(--border)] bg-[var(--card)] px-2 py-1">
                            <div className="text-[var(--text-muted)]">{t("models.colInputToken")}</div>
                            <div className="text-blue-400 font-mono">{stat ? formatTokens(stat.inputTokens) : "-"}</div>
                          </div>
                          <div className="rounded border border-[var(--border)] bg-[var(--card)] px-2 py-1">
                            <div className="text-[var(--text-muted)]">{t("models.colOutputToken")}</div>
                            <div className="text-emerald-400 font-mono">{stat ? formatTokens(stat.outputTokens) : "-"}</div>
                          </div>
                          <div className="rounded border border-[var(--border)] bg-[var(--card)] px-2 py-1">
                            <div className="text-[var(--text-muted)]">{t("models.colAvgResponse")}</div>
                            <div className="text-amber-400 font-mono">{stat ? formatMs(stat.avgResponseMs) : "-"}</div>
                          </div>
                          {hasDetail && (
                            <div className="rounded border border-[var(--border)] bg-[var(--card)] px-2 py-1">
                              <div className="text-[var(--text-muted)]">{t("models.colContext")}</div>
                              <div className="text-[var(--text)] font-mono">{formatNum(m.contextWindow || 0)}</div>
                            </div>
                          )}
                        </div>
                        {hasDetail && (
                          <div className="mt-2 flex flex-wrap gap-1">
                            {(m.input || []).map((inputType) => (
                              <span key={inputType} className="px-1.5 py-0.5 rounded bg-[var(--card)] text-[10px]">
                                {inputType === "text" ? "📝" : "🖼️"} {inputType}
                              </span>
                            ))}
                            <span className="px-1.5 py-0.5 rounded bg-[var(--card)] text-[10px]">
                              {t("models.colReasoning")}: {m.reasoning ? "✅" : "❌"}
                            </span>
                          </div>
                        )}
                        <div className="mt-2 flex items-center justify-between gap-2">
                          <button
                            onClick={() => testModel(provider.id, m.id, engineId)}
                            disabled={isTesting}
                            className={`px-3 py-1.5 rounded text-xs font-medium transition ${
                              isTesting
                                ? "bg-gray-500/20 text-gray-400 cursor-wait"
                                : "bg-[var(--accent)]/20 text-[var(--accent)] border border-[var(--accent)]/30 hover:bg-[var(--accent)]/40 cursor-pointer"
                            }`}
                          >
                            {isTesting ? t("common.testing") : t("common.test")}
                          </button>
                          {result && (
                            <span className={`text-[10px] ${result.ok ? "text-green-400" : "text-red-400"} truncate max-w-[56vw]`} title={result.ok ? result.text : result.error}>
                              {result.ok ? `✅ ${formatMs(result.elapsed)}` : `❌ ${result.error?.slice(0, 42)}`}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-[var(--text-muted)] text-xs border-b border-[var(--border)]">
                      <th className="text-left py-2 pr-4">{t("models.colModelId")}</th>
                      <th className="text-left py-2 pr-4">{t("models.colName")}</th>
                      <th className="text-left py-2 pr-4">{t("models.colAccessMode")}</th>
                      {hasDetail && <th className="text-left py-2 pr-4">{t("models.colContext")}</th>}
                      {hasDetail && <th className="text-left py-2 pr-4">{t("models.colMaxOutput")}</th>}
                      {hasDetail && <th className="text-left py-2 pr-4">{t("models.colInputType")}</th>}
                      {hasDetail && <th className="text-left py-2 pr-4">{t("models.colReasoning")}</th>}
                      <th className="text-right py-2 pr-4">{t("models.colInputToken")}</th>
                      <th className="text-right py-2 pr-4">{t("models.colOutputToken")}</th>
                      <th className="text-right py-2 pr-4">{t("models.colAvgResponse")}</th>
                      <th className="text-center py-2">{t("models.colTest")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {provider.models.map((m) => {
                      const stat = modelStats[`${providerKey}/${m.id}`] || modelStats[`${provider.id}/${m.id}`];
                      const testKey = `${providerKey}/${m.id}`;
                      const isTesting = testing[testKey];
                      const result = testResults[testKey];
                      return (
                      <tr key={m.id} className="border-b border-[var(--border)]/50">
                        <td className="py-2 pr-4 font-mono text-[var(--accent)]">{m.id}</td>
                        <td className="py-2 pr-4">{m.name || "-"}</td>
                        <td className="py-2 pr-4">
                          <span className="px-1.5 py-0.5 rounded bg-[var(--bg)] text-xs">
                            {provider.accessMode === "auth" ? t("models.accessModeAuth") : t("models.accessModeApiKey")}
                          </span>
                        </td>
                        {hasDetail && <td className="py-2 pr-4">{formatNum(m.contextWindow)}</td>}
                        {hasDetail && <td className="py-2 pr-4">{formatNum(m.maxTokens)}</td>}
                        {hasDetail && <td className="py-2 pr-4">
                          <div className="flex gap-1">
                            {(m.input || []).map((inputType) => (
                              <span
                                key={inputType}
                                className="px-1.5 py-0.5 rounded bg-[var(--bg)] text-xs"
                              >
                                {inputType === "text" ? "📝" : "🖼️"} {inputType}
                              </span>
                            ))}
                          </div>
                        </td>}
                        {hasDetail && <td className="py-2 pr-4">{m.reasoning ? "✅" : "❌"}</td>}
                        <td className="py-2 pr-4 text-right text-blue-400 font-mono text-xs">{stat ? formatTokens(stat.inputTokens) : "-"}</td>
                        <td className="py-2 pr-4 text-right text-emerald-400 font-mono text-xs">{stat ? formatTokens(stat.outputTokens) : "-"}</td>
                        <td className="py-2 pr-4 text-right text-amber-400 font-mono text-xs">{stat ? formatMs(stat.avgResponseMs) : "-"}</td>
                        <td className="py-2 text-center">
                          <div className="flex flex-col items-center gap-1">
                            <button
                              onClick={() => testModel(provider.id, m.id, engineId)}
                              disabled={isTesting}
                              className={`px-2 py-1 rounded text-xs font-medium transition ${
                                isTesting
                                  ? "bg-gray-500/20 text-gray-400 cursor-wait"
                                  : "bg-[var(--accent)]/20 text-[var(--accent)] border border-[var(--accent)]/30 hover:bg-[var(--accent)]/40 cursor-pointer"
                              }`}
                            >
                              {isTesting ? t("common.testing") : t("common.test")}
                            </button>
                            {result && (
                              <span className={`text-[10px] max-w-[140px] truncate ${result.ok ? "text-green-400" : "text-red-400"}`} title={result.ok ? result.text : result.error}>
                                {result.ok ? `✅ ${formatMs(result.elapsed)}` : `❌ ${result.error?.slice(0, 30)}`}
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
                </div>
                </>
                  )
                })()}
              </div>
            ) : (
              <div>
                <p className="text-[var(--text-muted)] text-sm">
                  {t("models.noExplicitModels")}
                </p>
                {(() => {
                  const providerStats = Object.values(modelStats).filter(s => s.provider === provider.id);
                  if (providerStats.length === 0) return null;
                  const totalInput = providerStats.reduce((s, m) => s + m.inputTokens, 0);
                  const totalOutput = providerStats.reduce((s, m) => s + m.outputTokens, 0);
                  const allRt = providerStats.filter(m => m.avgResponseMs > 0);
                  const avgRt = allRt.length > 0 ? Math.round(allRt.reduce((s, m) => s + m.avgResponseMs, 0) / allRt.length) : 0;
                  return (
                    <div className="flex flex-wrap gap-3 mt-3 text-xs">
                      {providerStats.map(s => {
                        const testKey = `${providerKey}/${s.modelId}`;
                        const isTesting = testing[testKey];
                        const result = testResults[testKey];
                        return (
                        <div key={s.modelId} className="flex items-center gap-3 px-3 py-2 rounded-lg bg-[var(--bg)] border border-[var(--border)]">
                          <span className="font-mono text-[var(--accent)]">{s.modelId}</span>
                          <span className="text-blue-400">Input: {formatTokens(s.inputTokens)}</span>
                          <span className="text-emerald-400">Output: {formatTokens(s.outputTokens)}</span>
                          <span className="text-amber-400">{formatMs(s.avgResponseMs)}</span>
                          <button
                            onClick={() => testModel(s.provider, s.modelId, engineId)}
                            disabled={isTesting}
                            className={`px-2 py-0.5 rounded text-xs font-medium transition ${
                              isTesting
                                ? "bg-gray-500/20 text-gray-400 cursor-wait"
                                : "bg-[var(--accent)]/20 text-[var(--accent)] border border-[var(--accent)]/30 hover:bg-[var(--accent)]/40 cursor-pointer"
                            }`}
                          >
                            {isTesting ? "⏳" : t("common.test")}
                          </button>
                          {result && (
                            <span className={`text-[10px] ${result.ok ? "text-green-400" : "text-red-400"}`} title={result.ok ? result.text : result.error}>
                              {result.ok ? `✅ ${formatMs(result.elapsed)}` : `❌ ${result.error?.slice(0, 30)}`}
                            </span>
                          )}
                        </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>
            )}
          </div>
        )})}
      </div>
    </main>
  );
}
