"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { EngineTabs } from "@/app/components/engine-tabs";
import { useI18n } from "@/lib/i18n";
import type { TaskBoardData, TaskCard, TaskLaneId, TaskKind, TaskPriority } from "@/lib/agent-activity-summary";

type EngineId = "openclaw" | "hermes";

type EngineTaskBoardData = TaskBoardData & {
  engineId?: EngineId;
  unsupported?: boolean;
  reason?: string;
};

const LANE_LABEL: Record<TaskLaneId, string> = {
  triage: "接入",
  ready: "待分配",
  running: "执行中",
  blocked: "阻塞",
  review: "待审查",
  done: "归档",
};

const LANE_STYLE: Record<TaskLaneId, { bar: string; chip: string }> = {
  triage: { bar: "bg-sky-400", chip: "border-sky-400/30 bg-sky-400/10 text-sky-200" },
  ready: { bar: "bg-cyan-300", chip: "border-cyan-300/30 bg-cyan-300/10 text-cyan-100" },
  running: { bar: "bg-emerald-400", chip: "border-emerald-400/30 bg-emerald-400/10 text-emerald-100" },
  blocked: { bar: "bg-red-400", chip: "border-red-400/30 bg-red-400/10 text-red-100" },
  review: { bar: "bg-amber-300", chip: "border-amber-300/30 bg-amber-300/10 text-amber-100" },
  done: { bar: "bg-slate-400", chip: "border-slate-400/25 bg-slate-400/10 text-slate-200" },
};

const KIND_LABEL: Record<TaskKind, string> = {
  "agent-run": "Agent",
  subagent: "Subtask",
  cron: "Cron",
  handoff: "Handoff",
};

const PRIORITY_STYLE: Record<TaskPriority, string> = {
  high: "border-red-400/40 bg-red-400/10 text-red-100",
  medium: "border-amber-300/40 bg-amber-300/10 text-amber-100",
  low: "border-slate-400/25 bg-slate-400/10 text-slate-200",
};

function formatTimeAgo(ts: number): string {
  if (!ts) return "-";
  const diff = Date.now() - ts;
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "刚刚";
  if (mins < 60) return `${mins} 分钟前`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} 小时前`;
  return `${Math.floor(hours / 24)} 天前`;
}

function formatDuration(ms: number): string {
  if (!ms) return "-";
  if (ms < 60000) return `${Math.max(1, Math.floor(ms / 1000))}s`;
  if (ms < 3600000) return `${Math.floor(ms / 60000)}m`;
  return `${(ms / 3600000).toFixed(1)}h`;
}

function Metric({ label, value, tone }: { label: string; value: number | string; tone?: string }) {
  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 py-3">
      <div className="text-[11px] text-[var(--text-muted)]">{label}</div>
      <div className={`mt-1 text-2xl font-bold ${tone ?? "text-[var(--text)]"}`}>{value}</div>
    </div>
  );
}

function TaskCardView({ task }: { task: TaskCard }) {
  const lane = LANE_STYLE[task.laneId];
  return (
    <article className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-3 shadow-sm transition hover:border-[var(--accent)]">
      <div className={`mb-3 h-1 rounded-full ${lane.bar}`} />
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span>{task.emoji}</span>
            <h3 className="truncate text-sm font-semibold text-[var(--text)]">{task.title}</h3>
          </div>
          <div className="mt-1 truncate text-[11px] text-[var(--text-muted)]">{task.agentName}</div>
        </div>
        <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] ${PRIORITY_STYLE[task.priority]}`}>
          {task.priority}
        </span>
      </div>
      <p className="mt-3 line-clamp-3 min-h-[3.75rem] text-xs leading-relaxed text-[var(--text-muted)]">{task.detail}</p>
      <div className="mt-3 flex flex-wrap gap-1.5">
        <span className="rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-0.5 text-[10px] text-[var(--text-muted)]">
          {KIND_LABEL[task.kind]}
        </span>
        <span className={`rounded border px-2 py-0.5 text-[10px] ${lane.chip}`}>{LANE_LABEL[task.laneId]}</span>
        {task.failureCount > 0 && (
          <span className="rounded border border-red-400/40 bg-red-400/10 px-2 py-0.5 text-[10px] text-red-100">
            {task.failureCount} failures
          </span>
        )}
      </div>
      <div className="mt-3 flex items-center justify-between text-[10px] text-[var(--text-muted)]">
        <span>{formatTimeAgo(task.updatedAt)}</span>
        <span>{task.attempts} events</span>
      </div>
      {task.evidence.length > 0 && (
        <div className="mt-3 space-y-1 border-t border-[var(--border)] pt-2">
          {task.evidence.slice(-2).map((item, index) => (
            <div key={`${task.id}-${index}`} className="truncate font-mono text-[10px] text-[var(--text-muted)]">
              {item}
            </div>
          ))}
        </div>
      )}
    </article>
  );
}

function SidePanel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
      <h2 className="text-sm font-semibold text-[var(--text)]">{title}</h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}

export default function TasksPage() {
  const { t } = useI18n();
  const [engine, setEngine] = useState<EngineId>("openclaw");
  const [data, setData] = useState<EngineTaskBoardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [focusLane, setFocusLane] = useState<TaskLaneId | "all">("all");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ engine });
      const res = await fetch(`/api/tasks?${params.toString()}`, { cache: "no-store" });
      const payload = await res.json();
      if (!res.ok || payload?.error) throw new Error(payload?.error || `HTTP ${res.status}`);
      setData(payload);
    } catch (err: any) {
      setError(err?.message || "Failed to load tasks");
    } finally {
      setLoading(false);
    }
  }, [engine]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 15000);
    return () => window.clearInterval(timer);
  }, [load]);

  const visibleLanes = useMemo(() => {
    if (!data) return [];
    return focusLane === "all" ? data.lanes : data.lanes.filter((lane) => lane.id === focusLane);
  }, [data, focusLane]);

  return (
    <main className="min-h-screen p-4 md:p-8">
      <div className="mx-auto max-w-[96rem]">
        <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h1 className="text-2xl font-bold">{t("tasks.title")}</h1>
            <p className="mt-1 text-sm text-[var(--text-muted)]">{t("tasks.subtitle")}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => void load()}
              disabled={loading}
              className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--bg)] transition hover:opacity-90 disabled:opacity-60"
            >
              {loading ? t("common.loading") : t("tasks.refresh")}
            </button>
            <Link
              href="/logs"
              className="rounded-lg border border-[var(--border)] bg-[var(--card)] px-4 py-2 text-sm transition hover:border-[var(--accent)]"
            >
              {t("nav.logs")}
            </Link>
          </div>
        </div>

        {error && (
          <div className="mb-5 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">
            {t("common.loadError")}: {error}
          </div>
        )}

        <section className="mb-5 rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
          <EngineTabs value={engine} onChange={(key) => {
            setEngine(key);
            setFocusLane("all");
          }} />
        </section>

        {loading && !data ? (
          <div className="flex min-h-[24rem] items-center justify-center text-sm text-[var(--text-muted)]">{t("common.loading")}</div>
        ) : data?.unsupported ? (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-6 text-sm text-amber-100">
            <div className="font-semibold">Hermes task board needs activity journal support</div>
            <p className="mt-2 text-amber-100/80">{data.reason || "This view needs engine activity journals with task/subagent semantics."}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Link
                href="/sessions?engine=hermes"
                className="rounded-lg border border-amber-500/30 bg-[var(--bg)] px-3 py-2 text-xs text-amber-100 transition hover:border-amber-300"
              >
                View Hermes sessions
              </Link>
              <Link
                href="/stats?engine=hermes"
                className="rounded-lg border border-amber-500/30 bg-[var(--bg)] px-3 py-2 text-xs text-amber-100 transition hover:border-amber-300"
              >
                View Hermes stats
              </Link>
            </div>
          </div>
        ) : data ? (
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-[18rem_minmax(0,1fr)_20rem]">
            <aside className="space-y-4">
              <div className="grid grid-cols-2 gap-3 xl:grid-cols-1">
                <Metric label="任务总数" value={data.summary.totalTasks} />
                <Metric label="执行中" value={data.summary.activeTasks} tone="text-emerald-300" />
                <Metric label="阻塞" value={data.summary.blockedTasks} tone="text-red-300" />
                <Metric label="待审查" value={data.summary.reviewTasks} tone="text-amber-300" />
              </div>
              <SidePanel title="阶段筛选">
                <div className="space-y-2">
                  <button
                    onClick={() => setFocusLane("all")}
                    className={`w-full rounded-lg border px-3 py-2 text-left text-sm transition ${focusLane === "all" ? "border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--text)]" : "border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)]"}`}
                  >
                    全部任务
                  </button>
                  {data.lanes.map((lane) => (
                    <button
                      key={lane.id}
                      onClick={() => setFocusLane(lane.id)}
                      className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-sm transition ${focusLane === lane.id ? "border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--text)]" : "border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)]"}`}
                    >
                      <span className="flex items-center gap-2">
                        <span className={`h-2 w-2 rounded-full ${LANE_STYLE[lane.id].bar}`} />
                        {LANE_LABEL[lane.id]}
                      </span>
                      <span>{lane.count}</span>
                    </button>
                  ))}
                </div>
              </SidePanel>
            </aside>

            <section className="min-w-0">
              <div className="mb-3 grid grid-cols-2 gap-3 md:grid-cols-4">
                <Metric label="自动化任务" value={data.summary.automationJobs} tone="text-cyan-300" />
                <Metric label="自动化失败" value={data.summary.failedAutomationJobs} tone="text-red-300" />
                <Metric label="空闲可分配" value={data.summary.idleAgents} tone="text-sky-300" />
                <Metric label="最近刷新" value={formatTimeAgo(data.generatedAt)} />
              </div>
              <div className="grid grid-cols-1 gap-4 2xl:grid-cols-3">
                {visibleLanes.map((lane) => (
                  <section key={lane.id} className="min-h-[32rem] rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3">
                    <div className="mb-3 flex items-center justify-between">
                      <div>
                        <div className="flex items-center gap-2 font-semibold text-[var(--text)]">
                          <span className={`h-2.5 w-2.5 rounded-full ${LANE_STYLE[lane.id].bar}`} />
                          {LANE_LABEL[lane.id]}
                        </div>
                        <div className="mt-1 text-xs text-[var(--text-muted)]">
                          {lane.count} tasks · {lane.highPriorityCount} high
                        </div>
                      </div>
                    </div>
                    <div className="space-y-3">
                      {lane.tasks.length === 0 ? (
                        <div className="rounded-lg border border-dashed border-[var(--border)] p-6 text-center text-xs text-[var(--text-muted)]">
                          {t("common.noData")}
                        </div>
                      ) : (
                        lane.tasks.map((task) => <TaskCardView key={task.id} task={task} />)
                      )}
                    </div>
                  </section>
                ))}
              </div>
            </section>

            <aside className="space-y-4">
              <SidePanel title="风险队列">
                <div className="space-y-2">
                  {data.risks.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-[var(--border)] p-4 text-center text-xs text-[var(--text-muted)]">
                      {t("common.noData")}
                    </div>
                  ) : (
                    data.risks.map((task) => (
                      <div key={task.id} className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-semibold text-[var(--text)]">{task.title}</span>
                          <span className={`rounded-full border px-2 py-0.5 text-[10px] ${PRIORITY_STYLE[task.priority]}`}>{task.priority}</span>
                        </div>
                        <div className="mt-1 text-[11px] text-[var(--text-muted)]">{task.agentName} · {formatDuration(task.ageMs)}</div>
                      </div>
                    ))
                  )}
                </div>
              </SidePanel>

              <SidePanel title="调度窗口">
                <div className="space-y-2">
                  {data.upcomingAutomation.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-[var(--border)] p-4 text-center text-xs text-[var(--text-muted)]">
                      {t("common.noData")}
                    </div>
                  ) : (
                    data.upcomingAutomation.map((task) => (
                      <div key={task.id} className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3">
                        <div className="truncate text-xs font-semibold text-[var(--text)]">{task.title}</div>
                        <div className="mt-1 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                          <span>{task.agentName}</span>
                          <span>{task.nextRunAt ? formatTimeAgo(task.nextRunAt) : task.statusText}</span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </SidePanel>

              <SidePanel title="事件流">
                <div className="space-y-3">
                  {data.recentActivity.map((item) => (
                    <div key={item.id} className="border-l border-[var(--border)] pl-3">
                      <div className="flex items-center gap-2 text-xs text-[var(--text)]">
                        <span>{item.emoji}</span>
                        <span className="font-semibold">{item.agentName}</span>
                      </div>
                      <div className="mt-1 line-clamp-2 text-[11px] text-[var(--text-muted)]">{item.text}</div>
                      <div className="mt-1 text-[10px] text-[var(--text-muted)]">{formatTimeAgo(item.timestamp)} · {LANE_LABEL[item.laneId]}</div>
                    </div>
                  ))}
                </div>
              </SidePanel>
            </aside>
          </div>
        ) : null}
      </div>
    </main>
  );
}
