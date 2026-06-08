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
const { buildEngineUpdateEntries } = require(path.join(repoRoot, "lib/updates-contract.ts"));

test("buildEngineUpdateEntries returns OpenClaw and Hermes config metadata", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "updates-contract-"));
  const openclawHome = path.join(root, ".openclaw");
  const hermesHome = path.join(root, ".hermes");
  fs.mkdirSync(openclawHome, { recursive: true });
  fs.mkdirSync(hermesHome, { recursive: true });
  fs.writeFileSync(path.join(hermesHome, "config.yaml"), "model:\n  default: test\n", "utf8");

  const entries = buildEngineUpdateEntries({
    openclawHome,
    hermesHome,
    openclawVersion: "openclaw 1.0.0",
    hermesVersion: "hermes 2.0.0",
  });

  assert.equal(entries.length, 2);
  assert.equal(entries[0].engineId, "openclaw");
  assert.equal(entries[1].engineId, "hermes");
  assert.equal(entries[1].version, "hermes 2.0.0");
  assert.ok(entries[1].configModifiedAt > 0);
});
