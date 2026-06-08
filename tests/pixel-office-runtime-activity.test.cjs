const test = require("node:test");
const assert = require("node:assert/strict");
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
const {
  buildRuntimeHeatmap,
  buildRuntimeIdleRankEntry,
  buildRuntimeOfficeActivities,
} = require(path.join(repoRoot, "lib/pixel-office/runtimeActivity.ts"));

test("buildRuntimeOfficeActivities uses display ids to isolate engines", () => {
  const agents = buildRuntimeOfficeActivities("hermes", [{
    engineId: "hermes",
    agentId: "main",
    displayId: "hermes:main",
    name: "main",
    emoji: "⚕",
    model: "default/test",
    session: { lastActive: Date.now(), totalTokens: 42, contextTokens: 0, sessionCount: 1, messageCount: 2 },
  }]);

  assert.equal(agents.length, 1);
  assert.equal(agents[0].agentId, "hermes:main");
  assert.equal(agents[0].state, "working");
});

test("buildRuntimeHeatmap creates a stable 7 by 24 grid", () => {
  const heatmap = buildRuntimeHeatmap("hermes:main", [{ updatedAt: Date.UTC(2026, 0, 5, 10), messageCount: 3 }]);
  assert.equal(heatmap.agentId, "hermes:main");
  assert.equal(heatmap.grid.length, 7);
  assert.equal(heatmap.grid[0].length, 24);
  assert.equal(heatmap.grid.flat().reduce((sum, value) => sum + value, 0), 3);
});

test("buildRuntimeIdleRankEntry derives a read-only idle summary from stats", () => {
  const entry = buildRuntimeIdleRankEntry("hermes:main", [
    { date: "2026-01-05", inputTokens: 10, outputTokens: 20, totalTokens: 30, messageCount: 5, avgResponseMs: 0 },
  ]);

  assert.equal(entry.agentId, "hermes:main");
  assert.equal(entry.activeMinutes, 4);
  assert.equal(entry.onlineMinutes, 1440);
});
