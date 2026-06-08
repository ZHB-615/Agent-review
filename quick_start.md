# 快速启动办法（中文）

Agent-review 支持监控多个本机 AI 自动化代理引擎，例如 OpenClaw 和 Hermes。原生 Linux 用户可以直接使用默认目录 `~/.openclaw` 和 `~/.hermes`，或复制 `.env.example` 为 `.env.local` 后修改路径。

## 1. 通过 Prompt 安装

```text
在 OpenClaw、Hermes 或你常用的本机代理工具中输入如下提示词，让代理帮你启动：
请帮我安装并运行这个 GitHub 项目，并把服务访问地址发给我：https://github.com/ZHB-615/Agent-review
```

## 2. 通过 Git 安装

```bash
git clone https://github.com/ZHB-615/Agent-review.git
cd Agent-review
npm install
npm run dev
```

生产模式：

```bash
npm run build
bash scripts/start-linux.sh
```

## 3. 通过 Skill 安装

```bash
npx clawhub install agent-review
```

安装后可通过这些关键词触发启动服务：

- "打开 Agent-review"
- "打开 agent review"
- "打开 AI agents dashboard"
- "打开多引擎机器人大盘"
- "open Agent-review"
- "open ai agents dashboard"
- "launch agent review"
- "start dashboard"

---

# Quick Start (English)

Agent-review can monitor multiple local AI automation engines, including OpenClaw and Hermes. Native Linux users can use the default `~/.openclaw` and `~/.hermes` paths, or copy `.env.example` to `.env.local` and edit the paths.

## 1. Install via Prompt

```text
In OpenClaw, Hermes, or your preferred local agent tool, send the prompt below and let the agent set it up:
Please help me install and run this GitHub project, and send me the service URL: https://github.com/ZHB-615/Agent-review
```

## 2. Install via Git

```bash
git clone https://github.com/ZHB-615/Agent-review.git
cd Agent-review
npm install
npm run dev
```

Production:

```bash
npm run build
bash scripts/start-linux.sh
```

## 3. Install via Skill

```bash
npx clawhub install agent-review
```

After installation, use these trigger phrases to start the service:

- "打开 Agent-review"
- "打开 agent review"
- "打开 AI agents dashboard"
- "打开多引擎机器人大盘"
- "open Agent-review"
- "open ai agents dashboard"
- "launch agent review"
- "start dashboard"
