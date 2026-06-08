const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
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
const {
  buildEngineModelTestResults,
  buildEngineSessionTestResults,
  buildEngineStatusList,
} = require(path.join(repoRoot, "lib/engine-deep-capabilities.ts"));

function makeHermesHome() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hermes-deep-"));
  fs.writeFileSync(path.join(root, "config.yaml"), [
    "model:",
    "  provider: openai",
    "  default: gpt-test",
    "agent:",
    "  profiles:",
    "    main: {}",
    "",
  ].join("\n"), "utf8");
  fs.mkdirSync(path.join(root, "sessions"), { recursive: true });
  fs.writeFileSync(path.join(root, "sessions", "session_one.json"), JSON.stringify({
    session_id: "one",
    session_start: new Date().toISOString(),
    last_updated: new Date().toISOString(),
    messages: [{ role: "assistant", content: "ok" }],
  }), "utf8");
  return root;
}

test("Hermes deep capability helpers return model, session, and status shapes", async () => {
  const home = makeHermesHome();
  const adapter = new HermesEngineAdapter({
    home,
    enabled: true,
    commandRunner: async () => ({ ok: true, stdout: "OK", stderr: "", exitCode: 0 }),
  });

  const modelResults = await buildEngineModelTestResults(adapter);
  assert.equal(modelResults.length, 1);
  assert.equal(modelResults[0].agentId, "hermes:main");
  assert.equal(modelResults[0].ok, true);

  const sessionResults = await buildEngineSessionTestResults(adapter);
  assert.equal(sessionResults.length, 1);
  assert.equal(sessionResults[0].agentId, "hermes:main");
  assert.equal(sessionResults[0].ok, true);

  const statuses = await buildEngineStatusList(adapter);
  assert.equal(statuses.length, 1);
  assert.equal(statuses[0].agentId, "hermes:main");
  assert.equal(statuses[0].state, "working");
});
