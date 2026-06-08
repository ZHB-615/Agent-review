const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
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
const { unsupportedEnginePayload } = require(path.join(repoRoot, "lib/engine-unsupported.ts"));

test("unsupportedEnginePayload keeps a stable empty shape", () => {
  const payload = unsupportedEnginePayload("hermes", "activityHeatmap", "Requires OpenClaw activity journals", { agents: [] });

  assert.equal(payload.engineId, "hermes");
  assert.equal(payload.feature, "activityHeatmap");
  assert.equal(payload.unsupported, true);
  assert.equal(payload.reason, "Requires OpenClaw activity journals");
  assert.deepEqual(payload.agents, []);
});
