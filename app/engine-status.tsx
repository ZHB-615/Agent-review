"use client";

import { useCallback, useEffect, useState } from "react";

type EngineDescriptor = {
  id: "openclaw" | "hermes";
  label: string;
  available: boolean;
  home?: string;
  warning?: string;
};

type EngineHealth = {
  engineId: "openclaw" | "hermes";
  ok: boolean;
  status: "healthy" | "warning" | "critical" | "unsupported";
  detail: string;
  responseMs?: number;
  version?: string;
};

type EngineStatusItem = {
  engine: EngineDescriptor;
  health?: EngineHealth;
};

function statusClass(status: EngineHealth["status"] | "missing") {
  if (status === "healthy") return "border-emerald-500/30 bg-emerald-500/10 text-emerald-200";
  if (status === "warning" || status === "unsupported") return "border-amber-500/30 bg-amber-500/10 text-amber-200";
  return "border-red-500/30 bg-red-500/10 text-red-200";
}

export function EngineStatus({ compact = false }: { compact?: boolean }) {
  const [items, setItems] = useState<EngineStatusItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/engines", { cache: "no-store" });
      const payload = await res.json();
      if (!res.ok || payload?.error) throw new Error(payload?.error || `HTTP ${res.status}`);
      const engines = Array.isArray(payload.engines) ? payload.engines as EngineDescriptor[] : [];
      const health = await Promise.all(engines.map(async (engine) => {
        try {
          const healthRes = await fetch(`/api/engines/${engine.id}/health`, { cache: "no-store" });
          const healthPayload = await healthRes.json();
          return { engine, health: healthRes.ok && !healthPayload?.error ? healthPayload as EngineHealth : undefined };
        } catch {
          return { engine, health: undefined };
        }
      }));
      setItems(health);
      setError(null);
    } catch (err: any) {
      setError(err?.message || "Failed to load engine status");
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 15000);
    return () => window.clearInterval(timer);
  }, [load]);

  if (error) {
    return (
      <span className={`rounded-full border border-red-500/30 bg-red-500/10 px-2 py-1 text-red-200 ${compact ? "text-[10px]" : "text-xs"}`}>
        Engines unavailable
      </span>
    );
  }

  if (items.length === 0) {
    return <span className={compact ? "text-[10px] text-[var(--text-muted)]" : "text-xs text-[var(--text-muted)]"}>Engines --</span>;
  }

  return (
    <div className="inline-flex flex-wrap items-center gap-1.5">
      {items.map(({ engine, health }) => {
        const status = engine.available ? health?.status || "warning" : "missing";
        const detail = health?.detail || engine.warning || engine.home || "-";
        return (
          <span
            key={engine.id}
            title={`${engine.label}: ${detail}`}
            className={`rounded-full border px-2 py-1 font-medium ${compact ? "text-[10px]" : "text-xs"} ${statusClass(status)}`}
          >
            {engine.label}
            <span className="ml-1 opacity-70">{status === "healthy" ? "ok" : status}</span>
          </span>
        );
      })}
    </div>
  );
}
