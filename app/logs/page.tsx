"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useI18n } from "@/lib/i18n";

type LogSource = {
  key: string;
  label: string;
  engineId?: "dashboard" | "openclaw" | "hermes";
  exists: boolean;
};

type LogsPayload = {
  file: string;
  label: string;
  engineId?: "dashboard" | "openclaw" | "hermes";
  path: string;
  tail: number;
  sources: LogSource[];
  exists: boolean;
  lines: string[];
  truncated: boolean;
  totalBytes: number;
  modifiedAt: number | null;
};

const TAIL_OPTIONS = [100, 200, 500, 1000];
const ENGINE_LABEL: Record<string, string> = {
  dashboard: "Dashboard",
  openclaw: "OpenClaw",
  hermes: "Hermes",
};

function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function formatTime(ts: number | null): string {
  return ts ? new Date(ts).toLocaleString() : "-";
}

export default function LogsPage() {
  const { t } = useI18n();
  const [file, setFile] = useState("dashboard");
  const [tail, setTail] = useState(200);
  const [data, setData] = useState<LogsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const sources = data?.sources || [{ key: "dashboard", label: "Dashboard", engineId: "dashboard" as const, exists: true }];
  const groupedSources = (["dashboard", "openclaw", "hermes"] as const)
    .map((engineId) => ({ engineId, sources: sources.filter((source) => (source.engineId || "dashboard") === engineId) }))
    .filter((group) => group.sources.length > 0);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ file, tail: String(tail) });
      const res = await fetch(`/api/logs?${params.toString()}`, { cache: "no-store" });
      const payload = await res.json();
      if (!res.ok || payload?.error) throw new Error(payload?.error || `HTTP ${res.status}`);
      setData(payload);
    } catch (err: any) {
      setError(err?.message || "Failed to load logs");
    } finally {
      setLoading(false);
    }
  }, [file, tail]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <main className="min-h-screen p-4 md:p-8 max-w-6xl mx-auto">
      <div className="mb-6 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-2xl font-bold">{t("logs.title")}</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">{t("logs.subtitle")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => void load()}
            disabled={loading}
            className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--bg)] transition hover:opacity-90 disabled:opacity-60"
          >
            {loading ? t("common.loading") : t("logs.refresh")}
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

      <section className="mb-6 rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-[1fr_auto_auto] md:items-end">
          <label className="block">
            <span className="mb-2 block text-xs font-medium text-[var(--text-muted)]">{t("logs.source")}</span>
            <select
              value={file}
              onChange={(event) => setFile(event.target.value)}
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--text)]"
            >
              {groupedSources.map((group) => (
                <optgroup key={group.engineId} label={ENGINE_LABEL[group.engineId]}>
                  {group.sources.map((source) => (
                    <option key={source.key} value={source.key}>
                      {source.label}{source.exists ? "" : ` (${t("logs.notFound")})`}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-2 block text-xs font-medium text-[var(--text-muted)]">{t("logs.tail")}</span>
            <select
              value={tail}
              onChange={(event) => setTail(Number(event.target.value))}
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--text)]"
            >
              {TAIL_OPTIONS.map((value) => (
                <option key={value} value={value}>{value}</option>
              ))}
            </select>
          </label>
          <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--text-muted)]">
            {data ? `${formatBytes(data.totalBytes)} / ${formatTime(data.modifiedAt)}` : "-"}
          </div>
        </div>
        {data && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
            <span className="rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1">
              {ENGINE_LABEL[data.engineId || "dashboard"] || data.engineId}
            </span>
            <span className="break-all">{data.path}</span>
          </div>
        )}
      </section>

      <section className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-[var(--text)]">{data?.label || t("logs.output")}</h2>
          {data?.truncated && <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-xs text-amber-200">{t("logs.truncated")}</span>}
        </div>
        {!data && loading ? (
          <div className="flex min-h-[18rem] items-center justify-center text-sm text-[var(--text-muted)]">{t("common.loading")}</div>
        ) : data && !data.exists ? (
          <div className="rounded-lg border border-dashed border-[var(--border)] bg-[var(--bg)] p-8 text-center text-sm text-[var(--text-muted)]">
            {t("logs.empty")}
          </div>
        ) : data && data.lines.length > 0 ? (
          <pre className="max-h-[62vh] overflow-auto rounded-lg border border-[var(--border)] bg-[var(--bg)] p-4 text-xs leading-relaxed text-[var(--text)]">
            {data.lines.map((line, index) => `${String(index + 1).padStart(4, " ")}  ${line}`).join("\n")}
          </pre>
        ) : (
          <div className="rounded-lg border border-dashed border-[var(--border)] bg-[var(--bg)] p-8 text-center text-sm text-[var(--text-muted)]">
            {t("common.noData")}
          </div>
        )}
      </section>
    </main>
  );
}
