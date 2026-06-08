"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { EngineTabs } from "@/app/components/engine-tabs";
import { useI18n } from "@/lib/i18n";

type RecoverySeverity = "healthy" | "warning" | "critical";
type RecoveryIssue = {
  id: string;
  agentId: string;
  sessionId: string;
  path: string;
  severity: RecoverySeverity;
  type: string;
  detail: string;
  size: number;
  modifiedAt: number;
};

type RecoveryPayload = {
  checkedAt: number;
  engineId?: "openclaw" | "hermes";
  unsupported?: boolean;
  reason?: string;
  summary: {
    agents: number;
    journals: number;
    trajectories: number;
    issues: number;
    critical: number;
    warning: number;
  };
  agents: { agentId: string; journalCount: number; trajectoryCount: number }[];
  issues: RecoveryIssue[];
};

type EngineId = "openclaw" | "hermes";

const SEVERITY_STYLE: Record<RecoverySeverity, string> = {
  healthy: "border-emerald-500/30 bg-emerald-500/10 text-emerald-200",
  warning: "border-amber-500/30 bg-amber-500/10 text-amber-200",
  critical: "border-red-500/30 bg-red-500/10 text-red-200",
};

function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function formatTime(ts: number): string {
  return ts ? new Date(ts).toLocaleString() : "-";
}

export default function RecoveryPage() {
  const { t } = useI18n();
  const [engine, setEngine] = useState<EngineId>("openclaw");
  const [data, setData] = useState<RecoveryPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ engine });
      const res = await fetch(`/api/recovery?${params.toString()}`, { cache: "no-store" });
      const payload = await res.json();
      if (!res.ok || payload?.error) throw new Error(payload?.error || `HTTP ${res.status}`);
      setData(payload);
    } catch (err: any) {
      setError(err?.message || "Failed to load recovery audit");
    } finally {
      setLoading(false);
    }
  }, [engine]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <main className="min-h-screen p-4 md:p-8 max-w-6xl mx-auto">
      <div className="mb-6 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-2xl font-bold">{t("recovery.title")}</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">{t("recovery.subtitle")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => void load()}
            disabled={loading}
            className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--bg)] transition hover:opacity-90 disabled:opacity-60"
          >
            {loading ? t("common.loading") : t("recovery.refresh")}
          </button>
          <Link
            href="/sessions"
            className="rounded-lg border border-[var(--border)] bg-[var(--card)] px-4 py-2 text-sm transition hover:border-[var(--accent)]"
          >
            {t("nav.monitorHub")}
          </Link>
        </div>
      </div>

      {error && (
        <div className="mb-6 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">
          {t("common.loadError")}: {error}
        </div>
      )}

      <section className="mb-6 rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
        <EngineTabs value={engine} onChange={setEngine} />
      </section>

      {!data && loading ? (
        <div className="flex min-h-[18rem] items-center justify-center text-sm text-[var(--text-muted)]">{t("common.loading")}</div>
      ) : data ? (
        <>
          {data.unsupported && (
            <div className="mb-6 rounded-xl border border-amber-500/30 bg-amber-500/10 p-5 text-sm text-amber-100">
              <div className="font-semibold">{engine === "hermes" ? "Hermes recovery audit needs recovery journal support" : "Unsupported engine"}</div>
              <p className="mt-1 text-amber-100/80">{data.reason || "This engine does not expose recovery journals with trajectory semantics."}</p>
            </div>
          )}
          <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-6">
            <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
              <div className="text-xs text-[var(--text-muted)]">{t("recovery.agents")}</div>
              <div className="mt-2 text-2xl font-bold text-[var(--text)]">{data.summary.agents}</div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
              <div className="text-xs text-[var(--text-muted)]">{t("recovery.journals")}</div>
              <div className="mt-2 text-2xl font-bold text-cyan-300">{data.summary.journals}</div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
              <div className="text-xs text-[var(--text-muted)]">{t("recovery.trajectories")}</div>
              <div className="mt-2 text-2xl font-bold text-sky-300">{data.summary.trajectories}</div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
              <div className="text-xs text-[var(--text-muted)]">{t("recovery.issues")}</div>
              <div className="mt-2 text-2xl font-bold text-amber-300">{data.summary.issues}</div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
              <div className="text-xs text-[var(--text-muted)]">{t("recovery.critical")}</div>
              <div className="mt-2 text-2xl font-bold text-red-300">{data.summary.critical}</div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
              <div className="text-xs text-[var(--text-muted)]">{t("recovery.warning")}</div>
              <div className="mt-2 text-2xl font-bold text-orange-300">{data.summary.warning}</div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[18rem_1fr]">
            <section className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
              <h2 className="mb-4 text-sm font-semibold text-[var(--text)]">{t("recovery.agentSummary")}</h2>
              <div className="space-y-2">
                {data.agents.map((agent) => (
                  <div key={agent.agentId} className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3">
                    <div className="font-semibold text-[var(--text)]">{agent.agentId}</div>
                    <div className="mt-1 text-xs text-[var(--text-muted)]">
                      {agent.journalCount} journals / {agent.trajectoryCount} trajectories
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
              <h2 className="mb-4 text-sm font-semibold text-[var(--text)]">{t("recovery.issueList")}</h2>
              {data.issues.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[var(--border)] bg-[var(--bg)] p-10 text-center text-sm text-[var(--text-muted)]">
                  {t("recovery.noIssues")}
                </div>
              ) : (
                <div className="space-y-3">
                  {data.issues.map((issue) => (
                    <article key={issue.id} className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-4">
                      <div className="mb-2 flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
                        <div className="min-w-0">
                          <div className="font-semibold text-[var(--text)]">{issue.agentId} / {issue.sessionId}</div>
                          <div className="mt-1 break-all font-mono text-[10px] text-[var(--text-muted)]">{issue.path}</div>
                        </div>
                        <span className={`shrink-0 rounded-full border px-2 py-1 text-xs ${SEVERITY_STYLE[issue.severity]}`}>
                          {issue.severity} / {issue.type}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--text-muted)]">{issue.detail}</p>
                      <div className="mt-3 flex flex-wrap gap-2 text-[10px] text-[var(--text-muted)]">
                        <span className="rounded border border-[var(--border)] bg-[var(--card)] px-2 py-1">{formatBytes(issue.size)}</span>
                        <span className="rounded border border-[var(--border)] bg-[var(--card)] px-2 py-1">{formatTime(issue.modifiedAt)}</span>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>
          </div>
        </>
      ) : null}
    </main>
  );
}
