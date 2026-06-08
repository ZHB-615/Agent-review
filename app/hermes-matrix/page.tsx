"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useI18n } from "@/lib/i18n";

type MatrixItem = {
  category: string;
  feature: string;
  route: string;
  status: "ready" | "combined" | "protected";
  note: string;
};

type MatrixPayload = {
  generatedAt: number;
  summary: {
    total: number;
    adapted: number;
    split: number;
    safeAlternative: number;
  };
  matrix: MatrixItem[];
};

const STATUS_STYLE: Record<MatrixItem["status"], string> = {
  ready: "border-emerald-500/30 bg-emerald-500/10 text-emerald-200",
  combined: "border-cyan-500/30 bg-cyan-500/10 text-cyan-200",
  protected: "border-amber-500/30 bg-amber-500/10 text-amber-200",
};

export default function HermesMatrixPage() {
  const { t } = useI18n();
  const [data, setData] = useState<MatrixPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/hermes-matrix", { cache: "no-store" });
      const payload = await res.json();
      if (!res.ok || payload?.error) throw new Error(payload?.error || `HTTP ${res.status}`);
      setData(payload);
    } catch (err: any) {
      setError(err?.message || "Failed to load matrix");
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
          <h1 className="text-2xl font-bold">{t("hermesMatrix.title")}</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">{t("hermesMatrix.subtitle")}</p>
        </div>
        <button
          onClick={() => void load()}
          disabled={loading}
          className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--bg)] transition hover:opacity-90 disabled:opacity-60"
        >
          {loading ? t("common.loading") : t("hermesMatrix.refresh")}
        </button>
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
              <div className="text-xs text-[var(--text-muted)]">{t("hermesMatrix.total")}</div>
              <div className="mt-2 text-2xl font-bold text-[var(--text)]">{data.summary.total}</div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
              <div className="text-xs text-[var(--text-muted)]">{t("hermesMatrix.adapted")}</div>
              <div className="mt-2 text-2xl font-bold text-emerald-300">{data.summary.adapted}</div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
              <div className="text-xs text-[var(--text-muted)]">{t("hermesMatrix.split")}</div>
              <div className="mt-2 text-2xl font-bold text-cyan-300">{data.summary.split}</div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
              <div className="text-xs text-[var(--text-muted)]">{t("hermesMatrix.safeAlternative")}</div>
              <div className="mt-2 text-2xl font-bold text-amber-300">{data.summary.safeAlternative}</div>
            </div>
          </div>

          <section className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
            <div className="grid grid-cols-1 gap-3">
              {data.matrix.map((item) => (
                <article key={item.category} className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-4">
                  <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                    <div className="min-w-0">
                      <div className="text-xs text-[var(--text-muted)]">{item.category}</div>
                      <h2 className="mt-1 text-base font-semibold text-[var(--text)]">{item.feature}</h2>
                      <Link href={item.route} className="mt-1 inline-flex text-sm font-semibold text-[var(--accent)] hover:underline">
                        {item.route}
                      </Link>
                    </div>
                    <span className={`shrink-0 rounded-full border px-2 py-1 text-xs ${STATUS_STYLE[item.status]}`}>
                      {item.status}
                    </span>
                  </div>
                  <p className="mt-3 text-xs leading-relaxed text-[var(--text-muted)]">{item.note}</p>
                </article>
              ))}
            </div>
          </section>
        </>
      ) : null}
    </main>
  );
}
