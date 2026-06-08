const assert = require("node:assert/strict");
const test = require("node:test");
const ts = require("typescript");
const path = require("node:path");
const fs = require("node:fs");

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
const { emptyUnsupportedTaskBoard } = require(path.join(repoRoot, "lib/task-board-contract.ts"));

test("emptyUnsupportedTaskBoard returns stable unsupported shape for Hermes", () => {
  const payload = emptyUnsupportedTaskBoard("hermes", "Task board currently requires OpenClaw activity journals");

  assert.equal(payload.engineId, "hermes");
  assert.equal(payload.unsupported, true);
  assert.equal(payload.summary.totalTasks, 0);
  assert.deepEqual(payload.lanes, []);
  assert.deepEqual(payload.risks, []);
  assert.deepEqual(payload.upcomingAutomation, []);
  assert.deepEqual(payload.recentActivity, []);
});
