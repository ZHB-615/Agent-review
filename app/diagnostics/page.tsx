"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useI18n } from "@/lib/i18n";

type CheckStatus = "healthy" | "warning" | "critical";

interface DiagnosticCheck {
  id: string;
  label: string;
  status: CheckStatus;
  detail: string;
}

interface DiagnosticsData {
  checkedAt: number;
  openclawHome: string;
  engines?: Array<{ id: string; label: string; available: boolean; home?: string; warning?: string; capabilities: string[] }>;
  summary: Record<CheckStatus, number>;
  counts: {
    agents: number;
    providers: number;
    agentDirectories: number;
    sessionJournals: number;
  };
  checks: DiagnosticCheck[];
}

const STATUS_STYLE: Record<CheckStatus, { label: string; className: string; dot: string }> = {
  healthy: { label: "Healthy", className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-200", dot: "bg-emerald-400" },
  warning: { label: "Warning", className: "border-amber-500/30 bg-amber-500/10 text-amber-200", dot: "bg-amber-400" },
  critical: { label: "Critical", className: "border-red-500/30 bg-red-500/10 text-red-200", dot: "bg-red-400" },
};

function formatTime(ts: number): string {
  if (!ts) return "-";
  return new Date(ts).toLocaleString();
}

function StatusPill({ status }: { status: CheckStatus }) {
  const style = STATUS_STYLE[status];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-1 text-xs font-medium ${style.className}`}>
      <span className={`h-2 w-2 rounded-full ${style.dot}`} />
      {style.label}
    </span>
  );
}

export default function DiagnosticsPage() {
  const { t } = useI18n();
  const [data, setData] = useState<DiagnosticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/diagnostics", { cache: "no-store" });
      const payload = await res.json();
      if (!res.ok || payload?.error) throw new Error(payload?.error || `HTTP ${res.status}`);
      setData(payload);
    } catch (err: any) {
      setError(err?.message || "Failed to load diagnostics");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <main className="min-h-screen p-4 md:p-8 max-w-6xl mx-auto">
      <div className="mb-6 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-2xl font-bold">{t("diagnostics.title")}</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">{t("diagnostics.subtitle")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => void load()}
            disabled={loading}
            className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--bg)] transition hover:opacity-90 disabled:opacity-60"
          >
            {loading ? t("common.loading") : t("diagnostics.refresh")}
          </button>
          <Link
            href="/"
            className="rounded-lg border border-[var(--border)] bg-[var(--card)] px-4 py-2 text-sm transition hover:border-[var(--accent)]"
          >
            {t("common.backHome")}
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
              <div className="text-xs text-[var(--text-muted)]">{t("diagnostics.agents")}</div>
              <div className="mt-2 text-2xl font-bold text-[var(--text)]">{data.counts.agents}</div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
              <div className="text-xs text-[var(--text-muted)]">{t("diagnostics.providers")}</div>
              <div className="mt-2 text-2xl font-bold text-[var(--text)]">{data.counts.providers}</div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
              <div className="text-xs text-[var(--text-muted)]">{t("diagnostics.sessions")}</div>
              <div className="mt-2 text-2xl font-bold text-[var(--text)]">{data.counts.sessionJournals}</div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
              <div className="text-xs text-[var(--text-muted)]">{t("diagnostics.checkedAt")}</div>
              <div className="mt-2 text-sm font-semibold text-[var(--text)]">{formatTime(data.checkedAt)}</div>
            </div>
          </div>

          <section className="mb-6 rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
            <div className="mb-4 flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text)]">{t("diagnostics.healthChecks")}</h2>
                <p className="mt-1 break-all text-xs text-[var(--text-muted)]">{data.openclawHome}</p>
              </div>
              <div className="flex flex-wrap gap-2 text-xs text-[var(--text-muted)]">
                <span>{data.summary.healthy} healthy</span>
                <span>{data.summary.warning} warning</span>
                <span>{data.summary.critical} critical</span>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {data.checks.map((check) => (
                <div key={check.id} className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-4">
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <div className="font-medium text-[var(--text)]">{check.label}</div>
                    <StatusPill status={check.status} />
                  </div>
                  <div className="break-all text-xs leading-relaxed text-[var(--text-muted)]">{check.detail}</div>
                </div>
              ))}
            </div>
          </section>

          {data.engines && data.engines.length > 0 && (
            <section className="mb-6 rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
              <h2 className="text-sm font-semibold text-[var(--text)]">Engines</h2>
              <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
                {data.engines.map((engine) => (
                  <div key={engine.id} className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-4">
                    <div className="mb-2 flex items-center justify-between gap-3">
                      <div>
                        <div className="font-medium text-[var(--text)]">{engine.label}</div>
                        <div className="mt-1 font-mono text-xs text-[var(--text-muted)]">{engine.id}</div>
                      </div>
                      <StatusPill status={engine.available ? "healthy" : "warning"} />
                    </div>
                    <div className="break-all text-xs text-[var(--text-muted)]">{engine.home || engine.warning || "-"}</div>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {engine.capabilities.map((capability) => (
                        <span key={capability} className="rounded-full border border-[var(--border)] bg-[var(--card)] px-2 py-0.5 text-[10px] text-[var(--text-muted)]">
                          {capability}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

        </>
      ) : null}
    </main>
  );
}
