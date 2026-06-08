const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const ts = require("typescript");

require.extensions[".ts"] = function loadTs(module, filename) {
  const source = fs.readFileSync(filename, "utf8");
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
    fileName: filename,
  }).outputText;
  module._compile(output, filename);
};

const repoRoot = path.resolve(__dirname, "..");
const { HermesEngineAdapter } = require(path.join(repoRoot, "lib/engines/hermes.ts"));

function makeHermesHome() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hermes-engine-"));
  fs.mkdirSync(path.join(root, "sessions"), { recursive: true });
  fs.writeFileSync(
    path.join(root, "config.yaml"),
    [
      "model:",
      "  provider: default",
      "custom_providers:",
      "  - name: default",
      "    api_key: sk-secret",
      "    base_url: https://example.test/v1",
      "    models:",
      "      gpt-test:",
      "        name: GPT Test",
      "        context_length: 12345",
      "    agent:",
      "      build: {}",
      "      plan: {}",
    ].join("\n"),
    "utf8"
  );
  fs.writeFileSync(
    path.join(root, "sessions", "session_abc.json"),
    JSON.stringify({
      session_id: "abc",
      model: "gpt-test",
      platform: "cli",
      session_start: "2026-05-30T10:00:00.000Z",
      last_updated: "2026-05-30T10:02:00.000Z",
      message_count: 2,
      messages: [
        { role: "user", content: "hello" },
        { role: "assistant", content: "ok" },
      ],
    }),
    "utf8"
  );
  return root;
}

test("HermesEngineAdapter reads config, agents, providers, sessions, and stats", async () => {
  const home = makeHermesHome();
  const adapter = new HermesEngineAdapter({ home, enabled: true, commandRunner: async () => ({ ok: true, stdout: "OK", stderr: "", exitCode: 0 }) });

  const descriptor = await adapter.describe();
  assert.equal(descriptor.id, "hermes");
  assert.equal(descriptor.available, true);

  const agents = await adapter.getAgents();
  assert.deepEqual(agents.map((agent) => agent.displayId), ["hermes:build", "hermes:plan"]);
  assert.equal(agents[0].model, "default/gpt-test");

  const providers = await adapter.getProviders();
  assert.equal(providers[0].engineId, "hermes");
  assert.equal(providers[0].id, "default");
  assert.equal(providers[0].models[0].id, "gpt-test");

  const sessions = await adapter.getSessions("build");
  assert.equal(sessions[0].engineId, "hermes");
  assert.equal(sessions[0].sessionId, "abc");
  assert.equal(sessions[0].type, "cli");

  const stats = await adapter.getStats("build");
  assert.equal(stats.daily[0].date, "2026-05-30");
  assert.equal(stats.daily[0].messageCount, 1);
});

test("HermesEngineAdapter health test uses command runner without leaking config", async () => {
  const home = makeHermesHome();
  const calls = [];
  const adapter = new HermesEngineAdapter({
    home,
    enabled: true,
    bin: "hermes",
    commandRunner: async (command, args) => {
      calls.push([command, args]);
      return { ok: true, stdout: "OK", stderr: "", exitCode: 0 };
    },
  });

  const result = await adapter.testSession("build");
  assert.equal(result.status, "ok");
  assert.equal(result.reply, "OK");
  assert.equal(calls[0][0], "hermes");
  assert.deepEqual(calls[0][1], ["-z", "Health check: reply with OK"]);
});

test("HermesEngineAdapter reads config and sessions through WSL command runner", async () => {
  const configText = [
    "model:",
    "  provider: default",
    "custom_providers:",
    "  - name: default",
    "    models:",
    "      gpt-wsl:",
    "        name: GPT WSL",
    "    agent:",
    "      build: {}",
  ].join("\n");
  const sessionText = JSON.stringify({
    session_id: "wsl",
    model: "gpt-wsl",
    platform: "cli",
    session_start: "2026-05-31T10:00:00.000Z",
    last_updated: "2026-05-31T10:01:00.000Z",
    messages: [{ role: "assistant", content: "ok" }],
  });
  const adapter = new HermesEngineAdapter({
    home: "/home/user/.hermes",
    wslDistro: "Ubuntu",
    enabled: true,
    commandRunner: async (_command, args) => {
      const rendered = args.join(" ");
      if (rendered.includes("config.yaml")) return { ok: true, stdout: configText, stderr: "", exitCode: 0 };
      if (rendered.includes("find")) return { ok: true, stdout: "/home/user/.hermes/sessions/session_wsl.json\n", stderr: "", exitCode: 0 };
      if (rendered.includes("session_wsl.json")) return { ok: true, stdout: sessionText, stderr: "", exitCode: 0 };
      return { ok: true, stdout: "OK", stderr: "", exitCode: 0 };
    },
  });

  const agents = await adapter.getAgents();
  assert.deepEqual(agents.map((agent) => agent.displayId), ["hermes:build"]);

  const sessions = await adapter.getSessions("build");
  assert.equal(sessions[0].sessionId, "wsl");
});

test("HermesEngineAdapter parses modern providers config format", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hermes-modern-"));
  fs.mkdirSync(path.join(root, "sessions"), { recursive: true });
  fs.writeFileSync(
    path.join(root, "config.yaml"),
    [
      "model:",
      "  default: gpt-5.5",
      "  provider: custom",
      "providers:",
      "  custom:",
      "    name: custom-endpoint",
      "    base_url: https://example.test/v1",
      "    api_key: sk-secret",
      "    models:",
      "      gpt-5.4:",
      "        name: GPT 5.4",
      "        context_length: 1000000",
      "        max_tokens: 900000",
      "      gpt-5.5:",
      "        name: GPT 5.5",
      "        context_length: 1000000",
      "        max_tokens: 900000",
    ].join("\n"),
    "utf8"
  );

  const adapter = new HermesEngineAdapter({ home: root, enabled: true });
  const agents = await adapter.getAgents();
  const providers = await adapter.getProviders();

  assert.equal(agents[0].model, "custom/gpt-5.5");
  assert.equal(providers[0].id, "custom");
  assert.equal(providers[0].api, "https://example.test/v1");
  assert.deepEqual(providers[0].models.map((model) => model.id), ["gpt-5.4", "gpt-5.5"]);
});
