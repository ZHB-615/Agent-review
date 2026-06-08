"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useI18n } from "@/lib/i18n";

type GoalArtifact = {
  id: string;
  title: string;
  path: string;
  source: "project" | "openclaw" | "hermes";
  kind: "goal" | "plan" | "report" | "task" | "summary" | "document";
  size: number;
  modifiedAt: number;
  preview: string;
};

type GoalsPayload = {
  generatedAt: number;
  summary: {
    total: number;
    project: number;
    openclaw: number;
    hermes: number;
    byKind: Record<string, number>;
  };
  artifacts: GoalArtifact[];
};

const KIND_STYLE: Record<GoalArtifact["kind"], string> = {
  goal: "border-emerald-500/30 bg-emerald-500/10 text-emerald-200",
  plan: "border-cyan-500/30 bg-cyan-500/10 text-cyan-200",
  report: "border-amber-500/30 bg-amber-500/10 text-amber-200",
  task: "border-purple-500/30 bg-purple-500/10 text-purple-200",
  summary: "border-sky-500/30 bg-sky-500/10 text-sky-200",
  document: "border-slate-500/30 bg-slate-500/10 text-slate-200",
};

const SOURCE_LABEL: Record<GoalArtifact["source"], string> = {
  project: "Project",
  openclaw: "OpenClaw",
  hermes: "Hermes",
};

function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function formatTime(ts: number): string {
  return ts ? new Date(ts).toLocaleString() : "-";
}

export default function GoalsPage() {
  const { t } = useI18n();
  const [data, setData] = useState<GoalsPayload | null>(null);
  const [filter, setFilter] = useState<"all" | GoalArtifact["source"]>("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/goals", { cache: "no-store" });
      const payload = await res.json();
      if (!res.ok || payload?.error) throw new Error(payload?.error || `HTTP ${res.status}`);
      setData(payload);
    } catch (err: any) {
      setError(err?.message || "Failed to load goals");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const artifacts = data?.artifacts.filter((artifact) => filter === "all" || artifact.source === filter) || [];
  const visibleSources = (filter === "all" ? ["project", "openclaw", "hermes"] : [filter]) as GoalArtifact["source"][];
  const groupedArtifacts = visibleSources
    .map((source) => ({ source, artifacts: artifacts.filter((artifact) => artifact.source === source) }))
    .filter((group) => group.artifacts.length > 0 || filter !== "all");

  return (
    <main className="min-h-screen p-4 md:p-8 max-w-6xl mx-auto">
      <div className="mb-6 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-2xl font-bold">{t("goals.title")}</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">{t("goals.subtitle")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => void load()}
            disabled={loading}
            className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--bg)] transition hover:opacity-90 disabled:opacity-60"
          >
            {loading ? t("common.loading") : t("goals.refresh")}
          </button>
          <Link
            href="/tasks"
            className="rounded-lg border border-[var(--border)] bg-[var(--card)] px-4 py-2 text-sm transition hover:border-[var(--accent)]"
          >
            {t("nav.tasks")}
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
          <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-5">
            <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
              <div className="text-xs text-[var(--text-muted)]">{t("goals.total")}</div>
              <div className="mt-2 text-2xl font-bold text-[var(--text)]">{data.summary.total}</div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
              <div className="text-xs text-[var(--text-muted)]">{t("goals.project")}</div>
              <div className="mt-2 text-2xl font-bold text-cyan-300">{data.summary.project}</div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
              <div className="text-xs text-[var(--text-muted)]">{t("goals.openclaw")}</div>
              <div className="mt-2 text-2xl font-bold text-emerald-300">{data.summary.openclaw}</div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
              <div className="text-xs text-[var(--text-muted)]">Hermes</div>
              <div className="mt-2 text-2xl font-bold text-violet-300">{data.summary.hermes || 0}</div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
              <div className="text-xs text-[var(--text-muted)]">{t("goals.planCount")}</div>
              <div className="mt-2 text-2xl font-bold text-amber-300">{data.summary.byKind.plan || 0}</div>
            </div>
          </div>

          <section className="mb-6 rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
            <div className="flex flex-wrap gap-2">
              {(["all", "project", "openclaw", "hermes"] as const).map((key) => (
                <button
                  key={key}
                  onClick={() => setFilter(key)}
                  className={`rounded-lg border px-3 py-2 text-xs transition ${filter === key ? "border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--accent)]" : "border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)]"}`}
                >
                  {key === "hermes" ? "Hermes" : t(`goals.filter.${key}`)}
                </button>
              ))}
            </div>
          </section>

          <section className="space-y-6">
            {artifacts.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--card)] p-10 text-center text-sm text-[var(--text-muted)]">
                {t("common.noData")}
              </div>
            ) : groupedArtifacts.map((group) => (
              <div key={group.source} className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
                <div className="mb-4 flex items-center justify-between gap-3">
                  <h2 className="text-sm font-semibold text-[var(--text)]">{SOURCE_LABEL[group.source]}</h2>
                  <span className="rounded-full border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-xs text-[var(--text-muted)]">
                    {group.artifacts.length}
                  </span>
                </div>
                {group.artifacts.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-[var(--border)] bg-[var(--bg)] p-8 text-center text-sm text-[var(--text-muted)]">
                    {group.source === "hermes" ? "Hermes data not found for this view" : t("common.noData")}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    {group.artifacts.map((artifact) => (
                      <article key={artifact.id} className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-5">
                        <div className="mb-3 flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <h3 className="truncate text-base font-semibold text-[var(--text)]">{artifact.title}</h3>
                            <div className="mt-1 truncate font-mono text-[10px] text-[var(--text-muted)]" title={artifact.path}>
                              {artifact.path}
                            </div>
                          </div>
                          <span className={`shrink-0 rounded-full border px-2 py-1 text-xs ${KIND_STYLE[artifact.kind]}`}>
                            {artifact.kind}
                          </span>
                        </div>
                        <p className="line-clamp-3 min-h-[3.75rem] text-xs leading-relaxed text-[var(--text-muted)]">
                          {artifact.preview || t("goals.noPreview")}
                        </p>
                        <div className="mt-4 flex flex-wrap items-center gap-2 text-[10px] text-[var(--text-muted)]">
                          <span className="rounded border border-[var(--border)] bg-[var(--card)] px-2 py-1">{artifact.source}</span>
                          <span className="rounded border border-[var(--border)] bg-[var(--card)] px-2 py-1">{formatBytes(artifact.size)}</span>
                          <span className="rounded border border-[var(--border)] bg-[var(--card)] px-2 py-1">{formatTime(artifact.modifiedAt)}</span>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </section>
        </>
      ) : null}
    </main>
  );
}
