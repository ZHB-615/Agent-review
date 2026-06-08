"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useI18n } from "@/lib/i18n";

type ToolStatus = {
  id: string;
  bin: string;
  required: boolean;
  ok: boolean;
  output: string;
  error?: string;
};

type TerminalAuditPayload = {
  checkedAt: number;
  summary: {
    tools: number;
    ok: number;
    requiredMissing: number;
    optionalMissing: number;
    platform: string;
    nodeVersion: string;
  };
  cwd: string;
  shell: string;
  pathEntries: string[];
  openclaw: {
    home: { path: string; exists: boolean; type: string; modifiedAt: number | null };
    config: { path: string; exists: boolean; type: string; modifiedAt: number | null };
  };
  hermes?: {
    home: { path: string; exists: boolean; type: string; modifiedAt: number | null };
    config: { path: string; exists: boolean; type: string; modifiedAt: number | null };
  };
  engines?: Record<string, {
    home: { path: string; exists: boolean; type: string; modifiedAt: number | null };
    config: { path: string; exists: boolean; type: string; modifiedAt: number | null };
  }>;
  tools: ToolStatus[];
};

function formatTime(ts: number | null): string {
  return ts ? new Date(ts).toLocaleString() : "-";
}

function Pill({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <span className={`rounded-full border px-2 py-1 text-xs ${ok ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200" : "border-red-500/30 bg-red-500/10 text-red-200"}`}>
      {children}
    </span>
  );
}

function EnginePathPanel({
  label,
  home,
  config,
}: {
  label: string;
  home: { path: string; exists: boolean; type: string; modifiedAt: number | null };
  config: { path: string; exists: boolean; type: string; modifiedAt: number | null };
}) {
  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-[var(--text)]">{label}</h3>
        <Pill ok={home.exists && config.exists}>{home.exists ? "home" : "missing"}</Pill>
      </div>
      <div className="space-y-2 text-xs">
        <div>
          <div className="text-[var(--text-muted)]">home</div>
          <div className="mt-1 break-all font-mono text-[var(--text)]">{home.path}</div>
          <div className="mt-1 text-[var(--text-muted)]">{home.type} / {formatTime(home.modifiedAt)}</div>
        </div>
        <div>
          <div className="text-[var(--text-muted)]">config</div>
          <div className="mt-1 break-all font-mono text-[var(--text)]">{config.path}</div>
          <div className="mt-1 text-[var(--text-muted)]">{config.type} / {formatTime(config.modifiedAt)}</div>
        </div>
      </div>
    </div>
  );
}

export default function TerminalAuditPage() {
  const { t } = useI18n();
  const [data, setData] = useState<TerminalAuditPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/terminal-audit", { cache: "no-store" });
      const payload = await res.json();
      if (!res.ok || payload?.error) throw new Error(payload?.error || `HTTP ${res.status}`);
      setData(payload);
    } catch (err: any) {
      setError(err?.message || "Failed to load terminal audit");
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
          <h1 className="text-2xl font-bold">{t("terminalAudit.title")}</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">{t("terminalAudit.subtitle")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => void load()}
            disabled={loading}
            className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--bg)] transition hover:opacity-90 disabled:opacity-60"
          >
            {loading ? t("common.loading") : t("terminalAudit.refresh")}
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
          <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-5">
            <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
              <div className="text-xs text-[var(--text-muted)]">{t("terminalAudit.tools")}</div>
              <div className="mt-2 text-2xl font-bold text-[var(--text)]">{data.summary.ok}/{data.summary.tools}</div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
              <div className="text-xs text-[var(--text-muted)]">{t("terminalAudit.requiredMissing")}</div>
              <div className="mt-2 text-2xl font-bold text-red-300">{data.summary.requiredMissing}</div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
              <div className="text-xs text-[var(--text-muted)]">{t("terminalAudit.optionalMissing")}</div>
              <div className="mt-2 text-2xl font-bold text-amber-300">{data.summary.optionalMissing}</div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
              <div className="text-xs text-[var(--text-muted)]">{t("terminalAudit.platform")}</div>
              <div className="mt-2 text-xl font-bold text-cyan-300">{data.summary.platform}</div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
              <div className="text-xs text-[var(--text-muted)]">{t("terminalAudit.node")}</div>
              <div className="mt-2 text-xl font-bold text-emerald-300">{data.summary.nodeVersion}</div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
              <h2 className="mb-4 text-sm font-semibold text-[var(--text)]">{t("terminalAudit.toolStatus")}</h2>
              <div className="space-y-3">
                {data.tools.map((tool) => (
                  <div key={tool.id} className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-semibold text-[var(--text)]">{tool.id}</div>
                        <div className="mt-1 break-all font-mono text-xs text-[var(--text-muted)]">{tool.output || tool.error || "-"}</div>
                      </div>
                      <Pill ok={tool.ok}>{tool.ok ? "OK" : tool.required ? "Missing" : "Optional"}</Pill>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
              <h2 className="mb-4 text-sm font-semibold text-[var(--text)]">{t("terminalAudit.environment")}</h2>
              <div className="space-y-3 text-xs">
                <div>
                  <div className="text-[var(--text-muted)]">cwd</div>
                  <div className="mt-1 break-all font-mono text-[var(--text)]">{data.cwd}</div>
                </div>
                <div>
                  <div className="text-[var(--text-muted)]">shell</div>
                  <div className="mt-1 break-all font-mono text-[var(--text)]">{data.shell || "-"}</div>
                </div>
                <div className="space-y-3">
                  <EnginePathPanel label="OpenClaw" home={data.openclaw.home} config={data.openclaw.config} />
                  {data.hermes && <EnginePathPanel label="Hermes" home={data.hermes.home} config={data.hermes.config} />}
                </div>
              </div>
            </section>
          </div>

          <section className="mt-6 rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
            <h2 className="mb-4 text-sm font-semibold text-[var(--text)]">PATH</h2>
            <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
              {data.pathEntries.map((entry, index) => (
                <div key={`${entry}-${index}`} className="break-all rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2 font-mono text-[10px] text-[var(--text-muted)]">
                  {entry}
                </div>
              ))}
            </div>
          </section>
        </>
      ) : null}
    </main>
  );
}
