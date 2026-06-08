# Agent-review

Agent-review is a dashboard for reviewing and monitoring local AI automation agents. It focuses on multi-engine visibility, session health, usage analytics, model diagnostics, alerting, and a real-time pixel office view for agent activity.

![Pixel Office Hospital Style](docs/9a9168b7-93f5-42ae-8d1e-dfd35d120b7e.png)

![Pixel Office Runtime Flow](docs/909e1cdf-4db7-46f0-ac81-1585ec520461.png)

## Highlights

- **Multi-engine overview** - Connect multiple local engines such as OpenClaw and Hermes, then review agents, models, sessions, health, logs, and workspace status from one dashboard.
- **Model diagnostics** - Inspect configured providers and models, including context window, output limits, reasoning support, and single-model connectivity checks.
- **Session monitoring** - Browse agent sessions by type, including DM, group, and scheduled sessions, with token usage and connectivity tests.
- **Usage analytics** - Track token consumption and response-time trends with daily, weekly, and monthly views.
- **Alert center** - Configure rules for model availability and bot response failures, with Feishu notification support.
- **Platform testing** - Run connectivity checks for Feishu, Discord, and configured DM sessions.
- **Pixel Office** - Visualize agents as animated pixel characters across multiple office styles, with walking, seating, room routing, and furniture interactions driven by runtime activity.
- **No database required** - Reads local engine configuration and session files directly from paths such as `~/.openclaw` and `~/.hermes`.
- **Bilingual UI** - Supports Chinese and English interface switching.

## Preview

![Task Board Preview](docs/1e7484b3-f68a-4522-85ab-f6bc7875ad75.png)

![Alert Center Preview](docs/66eab52b-88fe-4ee7-9571-51ea51235078.png)

## Getting Started

See [Quick Start](quick_start.md) for prompt, Git, and skill-based startup options.

```bash
git clone https://github.com/ZHB-615/Agent-review.git
cd Agent-review
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

## Configuration

By default, Agent-review reads OpenClaw from `~/.openclaw` and Hermes from `~/.hermes`. To use custom paths, create `.env.local` from `.env.example` and set:

```bash
OPENCLAW_HOME=/opt/openclaw
HERMES_HOME=/opt/hermes
```

Optional image generation support can be configured with an OpenAI-compatible endpoint:

```bash
OPENAI_BASE_URL=https://your-openai-compatible-endpoint
OPENAI_API_KEY=your-api-key
OPENAI_RESPONSE_MODEL=your-response-model
OPENAI_IMAGE_MODEL=your-image-model
```

Production code can call `POST /api/images/generate` with `{ "prompt": "..." }`. Generated images are saved under `public/assets/generated/openai-images`.

For native Linux deployment details, see [Linux Deployment](docs/linux-deployment.md).

## Docker Deployment

```bash
docker build -t agent-review .
docker run -d -p 3000:3000 agent-review
```

With custom engine paths:

```bash
docker run -d --name agent-review -p 3000:3000 \
  -e OPENCLAW_HOME=/opt/openclaw -e HERMES_HOME=/opt/hermes \
  -v /path/to/openclaw:/opt/openclaw -v /path/to/hermes:/opt/hermes \
  agent-review
```

## Tech Stack

- Next.js + TypeScript
- Tailwind CSS
- Local file-based configuration and runtime data

## License

This project is released under the MIT License. It is a derivative work based on MIT-licensed open-source code, with custom optimization, multi-engine support, diagnostics, and visual monitoring improvements added in this repository.

---

# Agent-review（中文）

Agent-review 是一个本机 AI Agent 监控与评审仪表盘，覆盖多引擎状态、会话健康、用量统计、模型诊断、告警通知，以及实时像素办公室可视化。

## 核心能力

- **多引擎总览** - 支持接入 OpenClaw、Hermes 等多个本机 engine，并统一查看 Agent、模型、会话、健康、日志和工作区状态。
- **模型诊断** - 展示 Provider、模型上下文、输出限制、推理能力，并支持单模型连通性测试。
- **会话监控** - 按 Agent 浏览私聊、群聊、定时任务等会话，查看 Token 用量并执行连通性测试。
- **用量分析** - 按天、周、月查看 Token 消耗和平均响应时间趋势。
- **告警中心** - 支持模型不可用、机器人无响应等规则，并可通过飞书通知。
- **平台测试** - 一键测试飞书、Discord 和 DM Session 的可用性。
- **像素办公室** - Agent 会以像素角色实时呈现工作状态，支持多种风格办公室、行走、就座、房间流转和家具互动。
- **无需数据库** - 直接读取 `~/.openclaw`、`~/.hermes` 等本机配置和会话数据。
- **中英文界面** - 支持界面语言切换。

## 快速开始

更多启动方式请见：[快速启动文档](quick_start.md)。

```bash
git clone https://github.com/ZHB-615/Agent-review.git
cd Agent-review
npm install
npm run dev
```

浏览器打开 [http://localhost:3000](http://localhost:3000) 即可。

## 许可证

本项目基于 MIT License 发布，是在 MIT 开源代码基础上继续扩展的衍生作品。本仓库包含后续优化、多引擎支持、诊断能力和可视化监控改造，并保留重新分发开源代码所需的原 MIT 许可证条款。
