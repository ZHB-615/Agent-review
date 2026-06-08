# Agent-review Linux Deployment

This dashboard is read-only for engine data. On a native Linux machine it reads OpenClaw and Hermes from the same Linux user that starts the dashboard.

## Default Paths

```bash
OpenClaw: ~/.openclaw
Hermes:   ~/.hermes
```

If both engines use those paths, no engine path variables are required.

## Development Start

```bash
cd /path/to/Agent-review
npm install
npm run dev
```

Open the dashboard at:

```text
http://localhost:3000
```

## Custom Engine Paths

Use environment variables when the engine homes are not under the current Linux user's home directory:

```bash
export OPENCLAW_HOME="/home/agent/.openclaw"
export HERMES_HOME="/home/agent/.hermes"
export HERMES_BIN="hermes"
npm run dev
```

`HERMES_BIN` can be an absolute path if Hermes is not in `PATH`.

For deployment, copy `.env.example` to `.env.local` and edit the paths:

```bash
cp .env.example .env.local
vim .env.local
```

## Production Start

```bash
export OPENCLAW_HOME="/home/agent/.openclaw"
export HERMES_HOME="/home/agent/.hermes"
npm run build
npm run start
```

Or use the included native Linux launcher after building:

```bash
bash scripts/start-linux.sh
```

## WSL Variables Are Windows-only

Do not set `HERMES_WSL_DISTRO` on native Linux. That variable is only for a Windows dashboard reading Hermes inside WSL.

## systemd Example

Create `/etc/systemd/system/agents-dashboard.service`:

```ini
[Unit]
Description=Agent-review
After=network.target

[Service]
Type=simple
User=agent
WorkingDirectory=/opt/agents-dashboard
EnvironmentFile=/opt/agents-dashboard/.env.local
ExecStart=/usr/bin/npm run start
Restart=on-failure
RestartSec=3

[Install]
WantedBy=multi-user.target
```

Then enable it:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now agents-dashboard
sudo systemctl status agents-dashboard
```

## Expected Behavior

- OpenClaw and Hermes are shown as separate engines.
- Features backed by shared engine data, such as config, models, sessions, stats, health, logs, goals, and workspace, should show engine-specific data.
- Features that depend on engine-specific activity or recovery journal semantics, such as the task board and recovery audit, show an explicit capability state for Hermes instead of failing.
