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
const {
  scanGoalRoot,
  scanHermesWslGoals,
  summarizeGoalArtifacts,
} = require(path.join(repoRoot, "lib/goals-scan.ts"));

test("scanGoalRoot returns hermes artifacts with separate summary counts", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "goals-hermes-"));
  fs.mkdirSync(path.join(root, "docs"), { recursive: true });
  fs.writeFileSync(path.join(root, "docs", "agent-plan.md"), "# Hermes Plan\n\nKeep sessions visible.", "utf8");

  const artifacts = scanGoalRoot("hermes", root);
  const summary = summarizeGoalArtifacts(artifacts);

  assert.equal(artifacts.length, 1);
  assert.equal(artifacts[0].id, "hermes:docs/agent-plan.md");
  assert.equal(artifacts[0].source, "hermes");
  assert.equal(summary.hermes, 1);
  assert.equal(summary.openclaw, 0);
});

test("scanHermesWslGoals wraps WSL output as hermes artifacts", async () => {
  const artifacts = await scanHermesWslGoals({
    distro: "Ubuntu",
    home: "/home/user/.hermes",
    commandRunner: async () => ({
      ok: true,
      exitCode: 0,
      stderr: "",
      stdout: JSON.stringify([
        {
          relative: "docs/recovery-plan.md",
          path: "/home/user/.hermes/docs/recovery-plan.md",
          size: 42,
          modifiedAt: 1770000000000,
          preview: "Hermes recovery plan",
        },
      ]),
    }),
  });

  assert.equal(artifacts.length, 1);
  assert.equal(artifacts[0].id, "hermes:docs/recovery-plan.md");
  assert.equal(artifacts[0].kind, "plan");
});
