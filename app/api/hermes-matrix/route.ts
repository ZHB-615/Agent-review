import { NextResponse } from "next/server";

const MATRIX = [
  {
    category: "会话",
    feature: "会话与统计",
    route: "/sessions",
    status: "ready",
    note: "按 agent 查看会话、消息量、token 与最近活跃状态。",
  },
  {
    category: "任务",
    feature: "任务看板",
    route: "/tasks",
    status: "ready",
    note: "按 agent 活动、subagent 与 cron 信息生成任务泳道。",
  },
  {
    category: "文件",
    feature: "工作区",
    route: "/workspace",
    status: "protected",
    note: "只读浏览 OPENCLAW_HOME 内配置、会话和本机资料，保留路径边界。",
  },
  {
    category: "运行",
    feature: "运行日志",
    route: "/logs",
    status: "ready",
    note: "集中查看 Dashboard、Next、OpenClaw、Gateway 日志尾部。",
  },
  {
    category: "配置",
    feature: "配置画像",
    route: "/profiles",
    status: "ready",
    note: "汇总 agent、model、channel、workspace 与 auth profile。",
  },
  {
    category: "用量",
    feature: "用量总览",
    route: "/usage",
    status: "ready",
    note: "聚合 token、响应时间、provider 分布和模型排行。",
  },
  {
    category: "目标",
    feature: "目标中心",
    route: "/goals",
    status: "ready",
    note: "集中查看本地计划、报告、PRD、summary 等工作产物。",
  },
  {
    category: "维护",
    feature: "更新状态",
    route: "/updates",
    status: "protected",
    note: "只读查看版本、git、构建、配置和 Gateway 状态。",
  },
  {
    category: "恢复",
    feature: "恢复审计",
    route: "/recovery",
    status: "protected",
    note: "审计 JSONL 会话和 trajectory 风险，不做自动写回。",
  },
  {
    category: "环境",
    feature: "终端审计",
    route: "/terminal-audit",
    status: "protected",
    note: "不开放任意命令执行，仅做白名单工具、PATH 与环境检查。",
  },
  {
    category: "健康",
    feature: "运行诊断",
    route: "/diagnostics",
    status: "ready",
    note: "检查 OpenClaw Home、Gateway、配置、会话、像素办公室和本地存储。",
  },
  {
    category: "设置",
    feature: "配置、版本与环境检查",
    route: "/profiles",
    status: "combined",
    note: "将配置、版本、环境分开展示，降低误操作风险。",
  },
  {
    category: "洞察",
    feature: "用量总览与像素办公室",
    route: "/usage",
    status: "combined",
    note: "通过用量趋势、模型排行和办公室热力图观察运行状态。",
  },
] as const;

export async function GET() {
  return NextResponse.json({
    generatedAt: Date.now(),
    summary: {
      total: MATRIX.length,
      adapted: MATRIX.filter((item) => item.status === "ready").length,
      split: MATRIX.filter((item) => item.status === "combined").length,
      safeAlternative: MATRIX.filter((item) => item.status === "protected").length,
    },
    matrix: MATRIX,
  });
}
