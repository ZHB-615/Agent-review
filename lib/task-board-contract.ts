import type { EngineId } from "./engines/types";
import type { TaskBoardData } from "./agent-activity-summary";

export type EngineTaskBoardData = TaskBoardData & {
  engineId: EngineId;
  unsupported?: boolean;
  reason?: string;
};

export function emptyUnsupportedTaskBoard(engineId: EngineId, reason: string): EngineTaskBoardData {
  return {
    engineId,
    unsupported: true,
    reason,
    generatedAt: Date.now(),
    summary: {
      totalTasks: 0,
      activeTasks: 0,
      blockedTasks: 0,
      reviewTasks: 0,
      automationJobs: 0,
      failedAutomationJobs: 0,
      idleAgents: 0,
    },
    lanes: [],
    risks: [],
    upcomingAutomation: [],
    recentActivity: [],
  };
}
