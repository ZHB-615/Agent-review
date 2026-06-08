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
const { getEngineAdapter, listEngineAdapters } = require(path.join(repoRoot, "lib/engines/index.ts"));

test("getEngineAdapter defaults unknown or missing engine to openclaw", () => {
  assert.equal(getEngineAdapter(undefined).id, "openclaw");
  assert.equal(getEngineAdapter("unknown").id, "openclaw");
  assert.equal(getEngineAdapter("hermes").id, "hermes");
});

test("listEngineAdapters includes openclaw and hermes", () => {
  assert.deepEqual(listEngineAdapters().map((adapter) => adapter.id), ["openclaw", "hermes"]);
});
