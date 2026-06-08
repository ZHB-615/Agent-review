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
const { handleGenerateImageRequest } = require(path.join(repoRoot, "lib/openai-image-api.ts"));

test("handleGenerateImageRequest saves generated image and returns public path", async () => {
  const outputRoot = fs.mkdtempSync(path.join(os.tmpdir(), "openai-image-api-"));
  const fetchImpl = async () => ({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({ output: [{ type: "image_generation_call", result: Buffer.from("png").toString("base64") }] }),
  });

  const result = await handleGenerateImageRequest({
    prompt: "draw an apple",
    apiKey: "test-key",
    baseUrl: "https://relay.example/v1",
    outputRoot,
    publicBasePath: "/assets/generated/openai-images",
    fetchImpl,
    now: () => 1780000000000,
  });

  assert.equal(result.model, "gpt-image-2");
  assert.equal(result.url, "/assets/generated/openai-images/image-1780000000000.png");
  assert.equal(fs.readFileSync(result.filePath).toString("utf8"), "png");
});

test("handleGenerateImageRequest rejects blank prompts", async () => {
  await assert.rejects(
    () =>
      handleGenerateImageRequest({
        prompt: " ",
        apiKey: "test-key",
        outputRoot: os.tmpdir(),
      }),
    /Image prompt is required/
  );
});
