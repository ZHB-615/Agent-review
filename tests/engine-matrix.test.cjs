const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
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
const { evaluateEngineMatrix } = require(path.join(repoRoot, "lib/engine-matrix.ts"));

function adapter(id, available) {
  return {
    id,
    label: id,
    capabilities: [],
    describe: async () => ({ id, label: id, available, capabilities: [] }),
  };
}

test("evaluateEngineMatrix covers openclaw-only", async () => {
  const result = await evaluateEngineMatrix([adapter("openclaw", true), adapter("hermes", false)]);
  assert.equal(result.caseName, "openclaw-only");
});

test("evaluateEngineMatrix covers hermes-only", async () => {
  const result = await evaluateEngineMatrix([adapter("openclaw", false), adapter("hermes", true)]);
  assert.equal(result.caseName, "hermes-only");
});

test("evaluateEngineMatrix covers both and none", async () => {
  assert.equal((await evaluateEngineMatrix([adapter("openclaw", true), adapter("hermes", true)])).caseName, "both");
  assert.equal((await evaluateEngineMatrix([adapter("openclaw", false), adapter("hermes", false)])).caseName, "none");
});
