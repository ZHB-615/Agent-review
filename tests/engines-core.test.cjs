const assert = require("node:assert/strict");
const test = require("node:test");
const path = require("node:path");
const ts = require("typescript");

require.extensions[".ts"] = function loadTs(module, filename) {
  const source = require("node:fs").readFileSync(filename, "utf8");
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
const { buildDisplayId, normalizeEngineId } = require(path.join(repoRoot, "lib/engines/types.ts"));
const { redactSecrets } = require(path.join(repoRoot, "lib/engines/secrets.ts"));
const { buildWslInvocation } = require(path.join(repoRoot, "lib/engines/command.ts"));

test("buildDisplayId prefixes agent ids by engine", () => {
  assert.equal(buildDisplayId("openclaw", "main"), "openclaw:main");
  assert.equal(buildDisplayId("hermes", "main"), "hermes:main");
});

test("normalizeEngineId preserves compatibility by defaulting to openclaw", () => {
  assert.equal(normalizeEngineId(null), "openclaw");
  assert.equal(normalizeEngineId(""), "openclaw");
  assert.equal(normalizeEngineId("hermes"), "hermes");
  assert.equal(normalizeEngineId("unknown"), "openclaw");
});

test("redactSecrets recursively removes credential values", () => {
  const redacted = redactSecrets({
    apiKey: "sk-real",
    nested: {
      api_key: "sk-nested",
      token: "tok-real",
      safe: "visible",
      list: [{ password: "pw-real" }, { model: "gpt-5" }],
    },
  });

  assert.equal(redacted.apiKey, "***");
  assert.equal(redacted.nested.api_key, "***");
  assert.equal(redacted.nested.token, "***");
  assert.equal(redacted.nested.safe, "visible");
  assert.equal(redacted.nested.list[0].password, "***");
  assert.equal(redacted.nested.list[1].model, "gpt-5");
});

test("buildWslInvocation wraps commands for a selected distro", () => {
  assert.deepEqual(buildWslInvocation("Ubuntu", "hermes", ["status"]), {
    command: "wsl.exe",
    args: ["-d", "Ubuntu", "--", "hermes", "status"],
  });
});
