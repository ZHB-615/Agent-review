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
const { redactSecrets } = require(path.join(repoRoot, "lib/engines/secrets.ts"));

test("redactSecrets removes credential-like values recursively", () => {
  const redacted = redactSecrets({
    gateway: { token: "real-token", hasToken: true },
    providers: [{ apiKey: "real-key", nested: { password: "pw", safe: "ok" } }],
  });
  const text = JSON.stringify(redacted);
  assert.equal(text.includes("real-token"), false);
  assert.equal(text.includes("real-key"), false);
  assert.equal(text.includes("pw"), false);
  assert.equal(JSON.stringify(redacted).includes("true"), false);
});

test("workspace route source keeps path traversal guard", () => {
  const source = fs.readFileSync(path.join(repoRoot, "app/api/workspace/route.ts"), "utf8");
  assert.match(source, /Path is outside engine workspace/);
  assert.match(source, /path\.resolve\(rootPath,\s*normalized\)/);
});

test("config API does not return raw gateway token", () => {
  const source = fs.readFileSync(path.join(repoRoot, "app/api/config/route.ts"), "utf8");
  assert.match(source, /token:\s*""/);
  assert.match(source, /hasToken:\s*Boolean\(config\.gateway\?\.auth\?\.token\)/);
});
