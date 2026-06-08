"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { EngineTabs } from "@/app/components/engine-tabs";
import { useI18n } from "@/lib/i18n";

type RuntimeProfile = {
  id: string;
  name: string;
  model: string;
  workspace: string | null;
  agentDir: string | null;
  channels: string[];
  providers: string[];
  authProfiles: string[];
  hasIdentity: boolean;
};

type EngineProfile = {
  engineId: string;
  agentId: string;
  displayId: string;
  name: string;
  emoji: string;
  model: string;
};

type ProfilesPayload = {
  openclawHome: string;
  configPath: string;
  defaults: { model: string; fallbacks: string[] };
  summary: {
    agents: number;
    providers: number;
    channels: number;
    authProfiles: number;
    runtimeAgents?: number;
    engines?: number;
  };
  engines?: Array<{ id: string; label: string; available: boolean; home?: string; warning?: string; capabilities: string[] }>;
  runtimeProfiles?: EngineProfile[];
  providers: string[];
  channels: { id: string; enabled: boolean }[];
  profiles: RuntimeProfile[];
};

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <div className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">{label}</div>
      <div className="mt-1 truncate font-mono text-xs text-[var(--text)]" title={value}>{value || "-"}</div>
    </div>
  );
}

export default function ProfilesPage() {
  const { t } = useI18n();
  const [data, setData] = useState<ProfilesPayload | null>(null);
  const [engineFilter, setEngineFilter] = useState<string>("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/profiles", { cache: "no-store" });
      const payload = await res.json();
      if (!res.ok || payload?.error) throw new Error(payload?.error || `HTTP ${res.status}`);
      setData(payload);
    } catch (err: any) {
      setError(err?.message || "Failed to load profiles");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const visibleRuntimeProfiles = data?.runtimeProfiles?.filter((profile) => engineFilter === "all" || profile.engineId === engineFilter) || [];

  return (
    <main className="min-h-screen p-4 md:p-8 max-w-6xl mx-auto">
      <div className="mb-6 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-2xl font-bold">{t("profiles.title")}</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">{t("profiles.subtitle")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => void load()}
            disabled={loading}
            className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--bg)] transition hover:opacity-90 disabled:opacity-60"
          >
            {loading ? t("common.loading") : t("profiles.refresh")}
          </button>
          <Link
            href="/workspace"
            className="rounded-lg border border-[var(--border)] bg-[var(--card)] px-4 py-2 text-sm transition hover:border-[var(--accent)]"
          >
            {t("nav.workspace")}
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
              <div className="text-xs text-[var(--text-muted)]">{t("profiles.agents")}</div>
              <div className="mt-2 text-2xl font-bold text-[var(--text)]">{data.summary.agents}</div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
              <div className="text-xs text-[var(--text-muted)]">{t("profiles.providers")}</div>
              <div className="mt-2 text-2xl font-bold text-cyan-300">{data.summary.providers}</div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
              <div className="text-xs text-[var(--text-muted)]">{t("profiles.channels")}</div>
              <div className="mt-2 text-2xl font-bold text-emerald-300">{data.summary.channels}</div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
              <div className="text-xs text-[var(--text-muted)]">{t("profiles.authProfiles")}</div>
              <div className="mt-2 text-2xl font-bold text-amber-300">{data.summary.authProfiles}</div>
            </div>
          </div>

          {data.engines && data.engines.length > 0 && (
            <section className="mb-6 rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
              <h2 className="text-sm font-semibold text-[var(--text)]">Runtime engines</h2>
              <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
                {data.engines.map((engine) => (
                  <div key={engine.id} className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="font-semibold text-[var(--text)]">{engine.label}</div>
                        <div className="mt-1 break-all font-mono text-xs text-[var(--text-muted)]">{engine.home || engine.warning || "-"}</div>
                      </div>
                      <span className={`rounded-full border px-2 py-1 text-xs ${engine.available ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200" : "border-amber-500/30 bg-amber-500/10 text-amber-200"}`}>
                        {engine.available ? "available" : "unavailable"}
                      </span>
                    </div>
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

          {data.runtimeProfiles && data.runtimeProfiles.length > 0 && (
            <section className="mb-6 rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
              <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <h2 className="text-sm font-semibold text-[var(--text)]">Runtime agents</h2>
                <EngineTabs value={engineFilter as "all" | "openclaw" | "hermes"} onChange={setEngineFilter} includeAll />
              </div>
              <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
                {visibleRuntimeProfiles.map((profile) => (
                  <div key={profile.displayId} className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-4">
                    <div className="flex items-center gap-3">
                      <span className="text-2xl">{profile.emoji}</span>
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-[var(--text)]">{profile.name}</div>
                        <div className="mt-1 font-mono text-xs text-[var(--text-muted)]">{profile.displayId}</div>
                      </div>
                    </div>
                    <div className="mt-3 font-mono text-xs text-[var(--accent)]">{profile.model}</div>
                  </div>
                ))}
                {visibleRuntimeProfiles.length === 0 && (
                  <div className="rounded-lg border border-dashed border-[var(--border)] bg-[var(--bg)] p-6 text-center text-sm text-[var(--text-muted)]">
                    {t("common.noData")}
                  </div>
                )}
              </div>
            </section>
          )}

          <section className="mb-6 rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
            <h2 className="text-sm font-semibold text-[var(--text)]">{t("profiles.runtimeBase")}</h2>
            <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
              <Field label="OPENCLAW_HOME" value={data.openclawHome} />
              <Field label="CONFIG" value={data.configPath} />
              <Field label={t("profiles.defaultModel")} value={data.defaults.model} />
              <Field label={t("profiles.fallbackModels")} value={data.defaults.fallbacks.join(", ") || "-"} />
            </div>
          </section>

          <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {data.profiles.map((profile) => (
              <article key={profile.id} className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
                <div className="mb-4 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="truncate text-lg font-semibold text-[var(--text)]">{profile.name}</h2>
                    <div className="mt-1 font-mono text-xs text-[var(--text-muted)]">{profile.id}</div>
                  </div>
                  <span className={`rounded-full border px-2 py-1 text-xs ${profile.hasIdentity ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200" : "border-amber-500/30 bg-amber-500/10 text-amber-200"}`}>
                    {profile.hasIdentity ? t("profiles.identityReady") : t("profiles.identityMissing")}
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-3">
                  <Field label={t("profiles.model")} value={profile.model} />
                  <Field label={t("profiles.workspace")} value={profile.workspace || "-"} />
                  <Field label={t("profiles.agentDir")} value={profile.agentDir || "-"} />
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  {profile.channels.map((channel) => (
                    <span key={channel} className="rounded-full border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-xs text-[var(--text-muted)]">
                      {channel}
                    </span>
                  ))}
                  {profile.providers.map((provider) => (
                    <span key={provider} className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2 py-1 text-xs text-cyan-200">
                      {provider}
                    </span>
                  ))}
                  {profile.authProfiles.map((auth) => (
                    <span key={auth} className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-xs text-amber-200">
                      {auth}
                    </span>
                  ))}
                </div>
              </article>
            ))}
          </section>
        </>
      ) : null}
    </main>
  );
}
