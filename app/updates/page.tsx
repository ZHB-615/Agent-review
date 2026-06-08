"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useI18n } from "@/lib/i18n";

type UpdatesPayload = {
  checkedAt: number;
  dashboard: {
    root: string;
    packageVersion: string | null;
    packageModifiedAt: number | null;
    lockModifiedAt: number | null;
    buildModifiedAt: number | null;
    git: {
      isRepo: boolean;
      version: string | null;
      branch: string | null;
      commit: string | null;
      dirty: boolean;
    };
  };
  openclaw: {
    home: string;
    configPath: string;
    configModifiedAt: number | null;
    cliVersion: string | null;
    package: null | {
      path: string;
      packageJson: string;
      version: string | null;
      modifiedAt: number | null;
    };
    gateway: {
      ok: boolean;
      status: string;
      responseMs?: number;
      checkedAt: number;
    };
  };
  hermes?: {
    home: string;
    configPath: string;
    configModifiedAt: number | null;
    cliVersion: string | null;
  };
  engines?: Array<{
    engineId: "openclaw" | "hermes";
    label: string;
    home: string;
    configPath: string;
    configModifiedAt: number | null;
    version: string | null;
  }>;
};

function formatTime(ts: number | null | undefined): string {
  return ts ? new Date(ts).toLocaleString() : "-";
}

function StatusPill({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span className={`inline-flex rounded-full border px-2 py-1 text-xs ${ok ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200" : "border-amber-500/30 bg-amber-500/10 text-amber-200"}`}>
      {label}
    </span>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid grid-cols-1 gap-1 border-b border-[var(--border)]/60 py-3 last:border-0 md:grid-cols-[11rem_1fr]">
      <div className="text-xs font-medium text-[var(--text-muted)]">{label}</div>
      <div className="break-all font-mono text-xs text-[var(--text)]">{value || "-"}</div>
    </div>
  );
}

export default function UpdatesPage() {
  const { t } = useI18n();
  const [data, setData] = useState<UpdatesPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/updates", { cache: "no-store" });
      const payload = await res.json();
      if (!res.ok || payload?.error) throw new Error(payload?.error || `HTTP ${res.status}`);
      setData(payload);
    } catch (err: any) {
      setError(err?.message || "Failed to load update status");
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
          <h1 className="text-2xl font-bold">{t("updates.title")}</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">{t("updates.subtitle")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => void load()}
            disabled={loading}
            className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--bg)] transition hover:opacity-90 disabled:opacity-60"
          >
            {loading ? t("common.loading") : t("updates.refresh")}
          </button>
          <Link
            href="/diagnostics"
            className="rounded-lg border border-[var(--border)] bg-[var(--card)] px-4 py-2 text-sm transition hover:border-[var(--accent)]"
          >
            {t("nav.diagnostics")}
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
          <div className="mb-6 grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
              <div className="text-xs text-[var(--text-muted)]">{t("updates.dashboardVersion")}</div>
              <div className="mt-2 text-xl font-bold text-[var(--text)]">{data.dashboard.git.version || data.dashboard.packageVersion || "-"}</div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
              <div className="text-xs text-[var(--text-muted)]">Runtime engines</div>
              <div className="mt-2 text-xl font-bold text-cyan-300">{data.engines?.length || 1}</div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
              <div className="text-xs text-[var(--text-muted)]">{t("updates.gateway")}</div>
              <div className="mt-2 flex items-center gap-2">
                <StatusPill ok={data.openclaw.gateway.ok} label={`${data.openclaw.gateway.status}${data.openclaw.gateway.responseMs ? ` / ${data.openclaw.gateway.responseMs}ms` : ""}`} />
              </div>
            </div>
          </div>

          {data.engines && (
            <section className="mb-6 rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
              <h2 className="mb-3 text-sm font-semibold text-[var(--text)]">Engines</h2>
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {data.engines.map((engine) => (
                  <div key={engine.engineId} className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-4">
                    <div className="mb-3 flex items-start justify-between gap-3">
                      <div>
                        <h3 className="font-semibold text-[var(--text)]">{engine.label}</h3>
                        <p className="mt-1 break-all font-mono text-xs text-[var(--text-muted)]">{engine.home}</p>
                      </div>
                      <StatusPill ok={Boolean(engine.version)} label={engine.version ? "version found" : "version unknown"} />
                    </div>
                    <InfoRow label="version" value={engine.version || "-"} />
                    <InfoRow label="config" value={engine.configPath} />
                    <InfoRow label="config mtime" value={formatTime(engine.configModifiedAt)} />
                  </div>
                ))}
              </div>
            </section>
          )}

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
              <div className="mb-3 flex items-center justify-between gap-3">
                <h2 className="text-sm font-semibold text-[var(--text)]">{t("updates.dashboard")}</h2>
                <StatusPill ok={!data.dashboard.git.dirty} label={data.dashboard.git.dirty ? t("updates.dirty") : t("updates.clean")} />
              </div>
              <InfoRow label="root" value={data.dashboard.root} />
              <InfoRow label="git" value={data.dashboard.git.isRepo ? `${data.dashboard.git.branch || "-"} / ${data.dashboard.git.commit || "-"}` : "not a git checkout"} />
              <InfoRow label="package" value={data.dashboard.packageVersion || "-"} />
              <InfoRow label="package.json" value={formatTime(data.dashboard.packageModifiedAt)} />
              <InfoRow label="package-lock" value={formatTime(data.dashboard.lockModifiedAt)} />
              <InfoRow label=".next build" value={formatTime(data.dashboard.buildModifiedAt)} />
            </section>

            <section className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
              <h2 className="mb-3 text-sm font-semibold text-[var(--text)]">{t("updates.openclaw")}</h2>
              <InfoRow label="home" value={data.openclaw.home} />
              <InfoRow label="config" value={data.openclaw.configPath} />
              <InfoRow label="config mtime" value={formatTime(data.openclaw.configModifiedAt)} />
              <InfoRow label="cli version" value={data.openclaw.cliVersion || "-"} />
              <InfoRow label="package path" value={data.openclaw.package?.path || "-"} />
              <InfoRow label="package version" value={data.openclaw.package?.version || "-"} />
              <InfoRow label="package mtime" value={formatTime(data.openclaw.package?.modifiedAt)} />
            </section>
          </div>
        </>
      ) : null}
    </main>
  );
}
