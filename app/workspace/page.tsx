"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { EngineTabs } from "@/app/components/engine-tabs";
import { useI18n } from "@/lib/i18n";

type EngineId = "openclaw" | "hermes";

type WorkspaceEntry = {
  name: string;
  type: "dir" | "file" | "other";
  path: string;
  size: number | null;
  modifiedAt: number;
  previewable: boolean;
};

type WorkspaceList = {
  engineId?: EngineId;
  root: string;
  path: string;
  parent: string | null;
  entries: WorkspaceEntry[];
};

type WorkspacePreview = {
  engineId?: EngineId;
  root: string;
  path: string;
  name: string;
  size: number;
  modifiedAt: number;
  preview: { type: "text" | "none"; content?: string; reason?: string };
};

function formatBytes(bytes: number | null): string {
  if (bytes === null) return "-";
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function formatTime(ts: number): string {
  if (!ts) return "-";
  return new Date(ts).toLocaleString();
}

function entryIcon(entry: WorkspaceEntry): string {
  if (entry.type === "dir") return "▣";
  if (entry.previewable) return "□";
  return "◇";
}

export default function WorkspacePage() {
  const { t } = useI18n();
  const [engine, setEngine] = useState<EngineId>("openclaw");
  const [currentPath, setCurrentPath] = useState(".");
  const [list, setList] = useState<WorkspaceList | null>(null);
  const [preview, setPreview] = useState<WorkspacePreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadList = useCallback(async (nextPath: string) => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ engine, path: nextPath });
      const res = await fetch(`/api/workspace?${params.toString()}`, { cache: "no-store" });
      const payload = await res.json();
      if (!res.ok || payload?.error) throw new Error(payload?.error || `HTTP ${res.status}`);
      setCurrentPath(payload.path || ".");
      setList(payload);
      setPreview(null);
    } catch (err: any) {
      setError(err?.message || "Failed to load workspace");
    } finally {
      setLoading(false);
    }
  }, [engine]);

  const loadPreview = useCallback(async (filePath: string) => {
    setPreviewLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ engine, mode: "preview", path: filePath });
      const res = await fetch(`/api/workspace?${params.toString()}`, { cache: "no-store" });
      const payload = await res.json();
      if (!res.ok || payload?.error) throw new Error(payload?.error || `HTTP ${res.status}`);
      setPreview(payload);
    } catch (err: any) {
      setError(err?.message || "Failed to preview file");
    } finally {
      setPreviewLoading(false);
    }
  }, [engine]);

  useEffect(() => {
    void loadList(".");
  }, [loadList]);

  return (
    <main className="min-h-screen p-4 md:p-8 max-w-6xl mx-auto">
      <div className="mb-6 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-2xl font-bold">{t("workspace.title")}</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">{t("workspace.subtitle")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => void loadList(currentPath)}
            disabled={loading}
            className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--bg)] transition hover:opacity-90 disabled:opacity-60"
          >
            {loading ? t("common.loading") : t("workspace.refresh")}
          </button>
          <Link
            href="/diagnostics"
            className="rounded-lg border border-[var(--border)] bg-[var(--card)] px-4 py-2 text-sm transition hover:border-[var(--accent)]"
          >
            {t("workspace.diagnostics")}
          </Link>
        </div>
      </div>

      {error && (
        <div className="mb-6 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">
          {t("common.loadError")}: {error}
        </div>
      )}

      <section className="mb-6 rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
        <EngineTabs
          value={engine}
          onChange={(key) => {
            setEngine(key);
            setCurrentPath(".");
            setPreview(null);
          }}
        />
      </section>

      <section className="mb-6 rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
        <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
          <div className="min-w-0">
            <div className="text-xs text-[var(--text-muted)]">{t("workspace.root")}</div>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-[var(--text-muted)]">
                {engine === "openclaw" ? "OpenClaw" : "Hermes"}
              </span>
              <span className="break-all font-mono text-[var(--text)]">{list?.root || "-"}</span>
            </div>
          </div>
          <div className="min-w-0 md:text-right">
            <div className="text-xs text-[var(--text-muted)]">{t("workspace.currentPath")}</div>
            <div className="mt-1 break-all font-mono text-xs text-[var(--text)]">{currentPath}</div>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(22rem,0.9fr)]">
        <section className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[var(--text)]">{t("workspace.files")}</h2>
            {list?.parent && (
              <button
                onClick={() => void loadList(list.parent || ".")}
                className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-xs transition hover:border-[var(--accent)]"
              >
                {t("workspace.up")}
              </button>
            )}
          </div>
          {loading ? (
            <div className="flex min-h-[16rem] items-center justify-center text-sm text-[var(--text-muted)]">{t("common.loading")}</div>
          ) : list && list.entries.length > 0 ? (
            <div className="overflow-hidden rounded-lg border border-[var(--border)]">
              {list.entries.map((entry) => (
                <button
                  key={entry.path}
                  onClick={() => entry.type === "dir" ? void loadList(entry.path) : void loadPreview(entry.path)}
                  className="grid w-full grid-cols-[1fr_auto] gap-3 border-b border-[var(--border)] bg-[var(--bg)] px-3 py-3 text-left text-sm transition last:border-b-0 hover:bg-[var(--card)]"
                >
                  <span className="min-w-0">
                    <span className="mr-2 text-[var(--text-muted)]">{entryIcon(entry)}</span>
                    <span className="font-medium text-[var(--text)]">{entry.name}</span>
                    <span className="mt-1 block truncate font-mono text-[10px] text-[var(--text-muted)]">{entry.path}</span>
                  </span>
                  <span className="text-right text-xs text-[var(--text-muted)]">
                    <span className="block">{formatBytes(entry.size)}</span>
                    <span className="mt-1 block">{formatTime(entry.modifiedAt)}</span>
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <div className="flex min-h-[16rem] items-center justify-center text-sm text-[var(--text-muted)]">{t("common.noData")}</div>
          )}
        </section>

        <section className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[var(--text)]">{t("workspace.preview")}</h2>
            {preview && <span className="text-xs text-[var(--text-muted)]">{formatBytes(preview.size)}</span>}
          </div>
          {previewLoading ? (
            <div className="flex min-h-[24rem] items-center justify-center text-sm text-[var(--text-muted)]">{t("common.loading")}</div>
          ) : preview ? (
            <div>
              <div className="mb-3 break-all font-mono text-xs text-[var(--text-muted)]">{preview.path}</div>
              {preview.preview.type === "text" ? (
                <pre className="max-h-[34rem] overflow-auto rounded-lg border border-[var(--border)] bg-[var(--bg)] p-4 text-xs leading-relaxed text-[var(--text)]">
                  {preview.preview.content}
                </pre>
              ) : (
                <div className="flex min-h-[24rem] items-center justify-center rounded-lg border border-dashed border-[var(--border)] bg-[var(--bg)] text-sm text-[var(--text-muted)]">
                  {preview.preview.reason === "file-too-large" ? t("workspace.fileTooLarge") : t("workspace.unsupported")}
                </div>
              )}
            </div>
          ) : (
            <div className="flex min-h-[24rem] items-center justify-center rounded-lg border border-dashed border-[var(--border)] bg-[var(--bg)] text-sm text-[var(--text-muted)]">
              {t("workspace.selectFile")}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
