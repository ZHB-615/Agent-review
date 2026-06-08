const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const ts = require("typescript");

require.extensions[".ts"] = function loadTs(module, filename) {
  const source = fs.readFileSync(filename, "utf8");
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    fileName: filename,
  }).outputText;
  module._compile(output, filename);
};

const repoRoot = path.resolve(__dirname, "..");
const {
  buildHermesPlatformResults,
  buildHermesTaskBoard,
  listHermesSkills,
  scanHermesRecovery,
} = require(path.join(repoRoot, "lib/hermes-deep-features.ts"));

test("buildHermesPlatformResults groups sessions by platform", () => {
  const agents = [{ engineId: "hermes", agentId: "main", displayId: "hermes:main", name: "main", emoji: "⚕", model: "p/m" }];
  const sessionsByAgent = new Map([["main", [
    { engineId: "hermes", key: "s1", type: "cli", target: "", sessionId: "one", updatedAt: 10, totalTokens: 1, contextTokens: 0, systemSent: false },
    { engineId: "hermes", key: "s2", type: "chat", target: "", sessionId: "two", updatedAt: 20, totalTokens: 1, contextTokens: 0, systemSent: false },
  ]]]);
  const results = buildHermesPlatformResults(agents, sessionsByAgent);
  assert.deepEqual(results.map((r) => r.platform).sort(), ["chat", "cli"]);
  assert.equal(results[0].agentId, "hermes:main");
});

test("buildHermesTaskBoard creates runtime session tasks", () => {
  const board = buildHermesTaskBoard([{ engineId: "hermes", agentId: "main", displayId: "hermes:main", name: "main", emoji: "⚕", model: "p/m", session: { lastActive: Date.now(), sessionCount: 1, messageCount: 2, totalTokens: 3, contextTokens: 0 } }]);
  assert.equal(board.summary.totalTasks, 1);
  assert.equal(board.lanes.find((lane) => lane.id === "running").count, 1);
});

test("scanHermesRecovery and listHermesSkills inspect Hermes home", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "hermes-features-"));
  fs.mkdirSync(path.join(home, "sessions"), { recursive: true });
  fs.writeFileSync(path.join(home, "sessions", "session_one.json"), JSON.stringify({ session_id: "one" }), "utf8");
  fs.mkdirSync(path.join(home, "skills", "triage"), { recursive: true });
  fs.writeFileSync(path.join(home, "skills", "triage", "SKILL.md"), "---\nname: triage\ndescription: classify tasks\n---\n", "utf8");

  const recovery = scanHermesRecovery(home);
  assert.equal(recovery.summary.journals, 1);
  assert.equal(recovery.summary.issues, 0);

  const skills = listHermesSkills(home);
  assert.equal(skills.total, 1);
  assert.equal(skills.skills[0].name, "triage");
});
