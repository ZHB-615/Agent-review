import type { AgentActivity, CronJobInfo, SubagentInfo } from "@/app/api/agent-activity/route";

export type TaskLaneId = "triage" | "ready" | "running" | "blocked" | "review" | "done";
export type TaskKind = "agent-run" | "subagent" | "cron" | "handoff";
export type TaskPriority = "high" | "medium" | "low";

export interface TaskCard {
  id: string;
  title: string;
  kind: TaskKind;
  laneId: TaskLaneId;
  priority: TaskPriority;
  agentId: string;
  agentName: string;
  emoji: string;
  detail: string;
  statusText: string;
  updatedAt: number;
  ageMs: number;
  attempts: number;
  failureCount: number;
  nextRunAt?: number;
  evidence: string[];
}

export interface TaskLane {
  id: TaskLaneId;
  tasks: TaskCard[];
  count: number;
  highPriorityCount: number;
}

export interface TaskBoardSummary {
  totalTasks: number;
  activeTasks: number;
  blockedTasks: number;
  reviewTasks: number;
  automationJobs: number;
  failedAutomationJobs: number;
  idleAgents: number;
}

export interface TaskBoardData {
  generatedAt: number;
  summary: TaskBoardSummary;
  lanes: TaskLane[];
  risks: TaskCard[];
  upcomingAutomation: TaskCard[];
  recentActivity: Array<{
    id: string;
    agentName: string;
    emoji: string;
    text: string;
    timestamp: number;
    laneId: TaskLaneId;
  }>;
}

const laneOrder: TaskLaneId[] = ["triage", "ready", "running", "blocked", "review", "done"];

function stableId(...parts: Array<string | number | undefined | null>): string {
  return parts.filter((part) => part !== undefined && part !== null && part !== "").join(":");
}

function ageMs(updatedAt: number, generatedAt: number): number {
  if (!updatedAt) return 0;
  return Math.max(0, generatedAt - updatedAt);
}

function priorityFor(age: number, failures = 0): TaskPriority {
  if (failures > 0 || age > 1000 * 60 * 60 * 4) return "high";
  if (age > 1000 * 60 * 20) return "medium";
  return "low";
}

function lastEvent(sub: SubagentInfo): { text: string; timestamp: number } | null {
  const events = sub.activityEvents ?? [];
  const event = events[events.length - 1];
  if (!event) return null;
  return { text: event.text, timestamp: event.at || 0 };
}

function taskFromSubagent(agent: AgentActivity, sub: SubagentInfo, generatedAt: number): TaskCard {
  const event = lastEvent(sub);
  const updatedAt = event?.timestamp || agent.lastActive || generatedAt;
  const age = ageMs(updatedAt, generatedAt);
  const text = event?.text || sub.label || sub.toolId || "subtask";
  const looksBlocked = /error|failed|失败|错误|blocked|timeout|超时|异常/i.test(text);
  return {
    id: stableId("subagent", agent.agentId, sub.sessionKey, sub.toolId),
    title: sub.label || sub.toolId || "Subtask",
    kind: "subagent",
    laneId: looksBlocked ? "blocked" : "running",
    priority: priorityFor(age, looksBlocked ? 1 : 0),
    agentId: agent.agentId,
    agentName: agent.name || agent.agentId,
    emoji: agent.emoji || "🤖",
    detail: text,
    statusText: looksBlocked ? "需要处理" : "执行中",
    updatedAt,
    ageMs: age,
    attempts: sub.activityEvents?.length ?? 0,
    failureCount: looksBlocked ? 1 : 0,
    evidence: (sub.activityEvents ?? []).slice(-3).map((item) => item.text),
  };
}

function laneForAgent(agent: AgentActivity): TaskLaneId {
  if (agent.state === "working") return "running";
  if (agent.state === "waiting") return "triage";
  if (agent.state === "idle") return "ready";
  return "done";
}

function taskFromAgent(agent: AgentActivity, generatedAt: number): TaskCard {
  const updatedAt = agent.lastActive || generatedAt;
  const age = ageMs(updatedAt, generatedAt);
  const laneId = laneForAgent(agent);
  const tool = agent.currentTool || agent.toolStatus || "";
  return {
    id: stableId("agent", agent.agentId),
    title: laneId === "ready" ? "等待分配" : laneId === "done" ? "离线归档" : tool || "Agent run",
    kind: "agent-run",
    laneId,
    priority: laneId === "triage" ? "medium" : priorityFor(age),
    agentId: agent.agentId,
    agentName: agent.name || agent.agentId,
    emoji: agent.emoji || "🤖",
    detail: tool || (laneId === "ready" ? "当前无执行任务，可接入新工作。" : "暂无运行详情。"),
    statusText: agent.state,
    updatedAt,
    ageMs: age,
    attempts: 1,
    failureCount: 0,
    evidence: [tool].filter(Boolean),
  };
}

function taskFromCron(agent: AgentActivity, job: CronJobInfo, generatedAt: number): TaskCard {
  const updatedAt = job.lastRunAt || job.nextRunAt || agent.lastActive || generatedAt;
  const age = ageMs(updatedAt, generatedAt);
  const failed = job.lastStatus === "failed" || job.consecutiveFailures > 0;
  const running = !!job.isRunning;
  return {
    id: stableId("cron", agent.agentId, job.key),
    title: job.label || job.key,
    kind: "cron",
    laneId: failed ? "blocked" : running ? "running" : "review",
    priority: priorityFor(age, job.consecutiveFailures),
    agentId: agent.agentId,
    agentName: agent.name || agent.agentId,
    emoji: agent.emoji || "🤖",
    detail: job.lastSummary || (job.nextRunAt ? "等待下次调度" : "暂无运行摘要"),
    statusText: failed ? "调度异常" : running ? "运行中" : "待审查",
    updatedAt,
    ageMs: age,
    attempts: job.lastRunAt ? 1 : 0,
    failureCount: job.consecutiveFailures || (failed ? 1 : 0),
    nextRunAt: job.nextRunAt,
    evidence: [job.lastSummary, job.lastStatus].filter(Boolean) as string[],
  };
}

function sortTasks(a: TaskCard, b: TaskCard): number {
  const priorityScore: Record<TaskPriority, number> = { high: 3, medium: 2, low: 1 };
  const byPriority = priorityScore[b.priority] - priorityScore[a.priority];
  if (byPriority !== 0) return byPriority;
  return b.updatedAt - a.updatedAt;
}

export function buildTaskBoardData(agents: AgentActivity[], generatedAt = Date.now()): TaskBoardData {
  const tasks: TaskCard[] = [];
  for (const agent of agents) {
    const subagents = agent.subagents ?? [];
    const cronJobs = agent.cronJobs ?? [];
    for (const sub of subagents) tasks.push(taskFromSubagent(agent, sub, generatedAt));
    for (const cron of cronJobs) tasks.push(taskFromCron(agent, cron, generatedAt));
    if (subagents.length === 0 && (agent.state === "working" || agent.state === "waiting" || agent.state === "idle")) {
      tasks.push(taskFromAgent(agent, generatedAt));
    }
  }

  const lanes = laneOrder.map((id) => {
    const laneTasks = tasks.filter((task) => task.laneId === id).sort(sortTasks);
    return {
      id,
      tasks: laneTasks,
      count: laneTasks.length,
      highPriorityCount: laneTasks.filter((task) => task.priority === "high").length,
    };
  });

  const risks = tasks
    .filter((task) => task.laneId === "blocked" || task.priority === "high")
    .sort(sortTasks)
    .slice(0, 8);
  const upcomingAutomation = tasks
    .filter((task) => task.kind === "cron")
    .sort((a, b) => (a.nextRunAt || Number.MAX_SAFE_INTEGER) - (b.nextRunAt || Number.MAX_SAFE_INTEGER))
    .slice(0, 8);
  const recentActivity = tasks
    .filter((task) => task.updatedAt > 0)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 10)
    .map((task) => ({
      id: task.id,
      agentName: task.agentName,
      emoji: task.emoji,
      text: task.detail,
      timestamp: task.updatedAt,
      laneId: task.laneId,
    }));

  const cronTasks = tasks.filter((task) => task.kind === "cron");

  return {
    generatedAt,
    summary: {
      totalTasks: tasks.length,
      activeTasks: tasks.filter((task) => task.laneId === "running").length,
      blockedTasks: tasks.filter((task) => task.laneId === "blocked").length,
      reviewTasks: tasks.filter((task) => task.laneId === "review").length,
      automationJobs: cronTasks.length,
      failedAutomationJobs: cronTasks.filter((task) => task.failureCount > 0).length,
      idleAgents: agents.filter((agent) => agent.state === "idle").length,
    },
    lanes,
    risks,
    upcomingAutomation,
    recentActivity,
  };
}
