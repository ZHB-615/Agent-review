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
const { buildRuntimeUsageEntry } = require(path.join(repoRoot, "lib/usage-contract.ts"));

test("buildRuntimeUsageEntry aggregates per-engine stats without mixing engine ids", () => {
  const entry = buildRuntimeUsageEntry("hermes", 2, [
    {
      daily: [{ date: "2026-05-31", inputTokens: 1, outputTokens: 2, totalTokens: 3, messageCount: 1, avgResponseMs: 10 }],
      weekly: [],
      monthly: [],
    },
    {
      daily: [{ date: "2026-05-31", inputTokens: 4, outputTokens: 5, totalTokens: 9, messageCount: 2, avgResponseMs: 20 }],
      weekly: [],
      monthly: [],
    },
  ]);

  assert.equal(entry.engineId, "hermes");
  assert.equal(entry.agents, 2);
  assert.equal(entry.summary.totalTokens, 12);
  assert.equal(entry.summary.messageCount, 3);
  assert.equal(entry.daily[0].date, "2026-05-31");
  assert.equal(entry.daily[0].avgResponseMs, 17);
});
