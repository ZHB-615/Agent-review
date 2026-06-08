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
  buildImageGenerationRequest,
  extractImageBase64,
  generateImageWithResponses,
  saveBase64Png,
} = require(path.join(repoRoot, "lib/openai-image-client.ts"));

test("buildImageGenerationRequest uses Responses image_generation defaults", () => {
  const body = buildImageGenerationRequest({ prompt: "draw an apple" });

  assert.equal(body.model, "gpt-5.5");
  assert.equal(body.input, "draw an apple");
  assert.deepEqual(body.tools, [
    {
      type: "image_generation",
      model: "gpt-image-2",
      size: "1024x1024",
      quality: "auto",
      output_format: "png",
      background: "auto",
    },
  ]);
});

test("extractImageBase64 supports direct image_generation result strings", () => {
  const response = {
    output: [
      {
        type: "image_generation_call",
        result: "QUJD",
        revised_prompt: "apple",
      },
    ],
  };

  assert.equal(extractImageBase64(response), "QUJD");
});

test("extractImageBase64 supports nested b64_json image data", () => {
  const response = {
    output: [
      {
        type: "message",
        content: [
          {
            type: "output_image",
            image: { b64_json: "REVG" },
          },
        ],
      },
    ],
  };

  assert.equal(extractImageBase64(response), "REVG");
});

test("extractImageBase64 throws when no image output exists", () => {
  assert.throws(
    () => extractImageBase64({ output: [{ type: "message", content: [] }] }),
    /No base64 image output/
  );
});

test("saveBase64Png writes decoded PNG bytes", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openai-image-client-"));
  const target = path.join(dir, "test.png");

  saveBase64Png(Buffer.from("png-bytes").toString("base64"), target);

  assert.equal(fs.readFileSync(target).toString("utf8"), "png-bytes");
});

test("saveBase64Png rejects invalid base64 strings", () => {
  const target = path.join(os.tmpdir(), "invalid-openai-image.png");

  assert.throws(() => saveBase64Png("not base64!", target), /Invalid base64 image data/);
});

test("generateImageWithResponses posts to the configured Responses endpoint", async () => {
  let capturedUrl = "";
  let capturedBody = {};
  const fetchImpl = async (url, init) => {
    capturedUrl = url;
    capturedBody = JSON.parse(init.body);
    assert.equal(init.method, "POST");
    assert.equal(init.headers.Authorization, "Bearer test-key");
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ output: [{ type: "image_generation_call", result: "QUJD" }] }),
    };
  };

  const result = await generateImageWithResponses({
    prompt: "draw an apple",
    apiKey: "test-key",
    baseUrl: "https://relay.example/v1",
    fetchImpl,
  });

  assert.equal(capturedUrl, "https://relay.example/v1/responses");
  assert.equal(capturedBody.tools[0].type, "image_generation");
  assert.equal(result.imageBase64, "QUJD");
});

test("generateImageWithResponses reports non-2xx provider errors", async () => {
  await assert.rejects(
    () =>
      generateImageWithResponses({
        prompt: "draw an apple",
        apiKey: "test-key",
        baseUrl: "https://relay.example",
        fetchImpl: async () => ({
          ok: false,
          status: 401,
          text: async () => "unauthorized",
        }),
      }),
    /Image generation request failed with status 401: unauthorized/
  );
});
