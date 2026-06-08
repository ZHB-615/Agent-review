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
const { buildEnginePathStates } = require(path.join(repoRoot, "lib/terminal-audit-contract.ts"));

test("buildEnginePathStates returns separate OpenClaw and Hermes path states", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "terminal-audit-"));
  const openclawHome = path.join(root, ".openclaw");
  const hermesHome = path.join(root, ".hermes");
  fs.mkdirSync(openclawHome, { recursive: true });

  const states = buildEnginePathStates({ openclawHome, hermesHome });

  assert.equal(states.openclaw.home.path, openclawHome);
  assert.equal(states.openclaw.home.exists, true);
  assert.equal(states.hermes.home.path, hermesHome);
  assert.equal(states.hermes.home.exists, false);
  assert.equal(states.hermes.config.path, path.join(hermesHome, "config.yaml"));
});
