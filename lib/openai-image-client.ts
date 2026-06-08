import fs from "node:fs";
import path from "node:path";

export type ImageSize = "1024x1024" | "1024x1536" | "1536x1024" | "auto";
export type ImageQuality = "auto" | "low" | "medium" | "high";
export type ImageOutputFormat = "png" | "jpeg" | "webp";
export type ImageBackground = "auto" | "transparent" | "opaque";

export type ImageGenerationOptions = {
  prompt: string;
  responseModel?: string;
  imageModel?: string;
  size?: ImageSize;
  quality?: ImageQuality;
  outputFormat?: ImageOutputFormat;
  background?: ImageBackground;
};

export type ImageGenerationRequest = {
  model: string;
  input: string;
  tools: Array<{
    type: "image_generation";
    model: string;
    size: ImageSize;
    quality: ImageQuality;
    output_format: ImageOutputFormat;
    background: ImageBackground;
  }>;
};

export type GenerateImageWithResponsesOptions = ImageGenerationOptions & {
  apiKey?: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
};

export type GenerateImageResult = {
  imageBase64: string;
  response: unknown;
};

const DEFAULT_BASE_URL = "https://api.openai.com/v1";
const DEFAULT_RESPONSE_MODEL = "gpt-5.5";
const DEFAULT_IMAGE_MODEL = "gpt-image-2";

export function buildImageGenerationRequest(options: ImageGenerationOptions): ImageGenerationRequest {
  const prompt = options.prompt.trim();
  if (!prompt) {
    throw new Error("Image prompt is required.");
  }

  return {
    model: options.responseModel || process.env.OPENAI_RESPONSE_MODEL || DEFAULT_RESPONSE_MODEL,
    input: prompt,
    tools: [
      {
        type: "image_generation",
        model: options.imageModel || process.env.OPENAI_IMAGE_MODEL || DEFAULT_IMAGE_MODEL,
        size: options.size || "1024x1024",
        quality: options.quality || "auto",
        output_format: options.outputFormat || "png",
        background: options.background || "auto",
      },
    ],
  };
}

export async function generateImageWithResponses(options: GenerateImageWithResponsesOptions): Promise<GenerateImageResult> {
  const apiKey = options.apiKey || process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error("OPENAI_API_KEY is required for image generation.");
  }

  const fetcher = options.fetchImpl || globalThis.fetch;
  if (!fetcher) {
    throw new Error("fetch is not available in this runtime.");
  }

  const url = `${normalizeBaseUrl(options.baseUrl || process.env.OPENAI_BASE_URL || DEFAULT_BASE_URL)}/responses`;
  const response = await fetcher(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(buildImageGenerationRequest(options)),
  });

  const text = await response.text();
  if (!response.ok) {
    throw new Error(`Image generation request failed with status ${response.status}: ${text}`);
  }

  const payload = text ? JSON.parse(text) : {};
  return {
    imageBase64: extractImageBase64(payload),
    response: payload,
  };
}

export function extractImageBase64(response: unknown): string {
  const found = findBase64Image(response);
  if (!found) {
    throw new Error("No base64 image output was found in the Responses API payload.");
  }
  return found;
}

export function saveBase64Png(base64: string, outputPath: string): string {
  if (!isValidBase64(base64)) {
    throw new Error("Invalid base64 image data.");
  }

  const buffer = Buffer.from(base64, "base64");
  if (buffer.length === 0) {
    throw new Error("Cannot save an empty base64 image.");
  }

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, buffer);
  return outputPath;
}

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, "").replace(/\/v1$/, "/v1");
}

function findBase64Image(value: unknown): string | null {
  if (!value || typeof value !== "object") {
    return null;
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findBase64Image(item);
      if (found) return found;
    }
    return null;
  }

  const record = value as Record<string, unknown>;
  for (const key of ["result", "b64_json", "image_base64"]) {
    if (typeof record[key] === "string" && record[key].trim()) {
      return record[key] as string;
    }
  }

  for (const nested of Object.values(record)) {
    const found = findBase64Image(nested);
    if (found) return found;
  }

  return null;
}

function isValidBase64(value: string): boolean {
  const normalized = value.replace(/\s/g, "");
  if (!normalized || normalized.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(normalized)) {
    return false;
  }
  return Buffer.from(normalized, "base64").toString("base64") === normalized;
}
