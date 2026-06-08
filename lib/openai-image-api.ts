import path from "node:path";
import {
  type GenerateImageWithResponsesOptions,
  generateImageWithResponses,
  saveBase64Png,
} from "./openai-image-client";

export type HandleGenerateImageRequestOptions = GenerateImageWithResponsesOptions & {
  outputRoot?: string;
  publicBasePath?: string;
  now?: () => number;
};

export type HandleGenerateImageRequestResult = {
  model: string;
  url: string;
  filePath: string;
};

const DEFAULT_PUBLIC_BASE_PATH = "/assets/generated/openai-images";
const DEFAULT_OUTPUT_ROOT = path.join(process.cwd(), "public", "assets", "generated", "openai-images");

export async function handleGenerateImageRequest(
  options: HandleGenerateImageRequestOptions
): Promise<HandleGenerateImageRequestResult> {
  const imageModel = options.imageModel || process.env.OPENAI_IMAGE_MODEL || "gpt-image-2";
  const outputRoot = options.outputRoot || DEFAULT_OUTPUT_ROOT;
  const publicBasePath = (options.publicBasePath || DEFAULT_PUBLIC_BASE_PATH).replace(/\/+$/, "");
  const timestamp = options.now ? options.now() : Date.now();
  const extension = options.outputFormat || "png";
  const fileName = `image-${timestamp}.${extension}`;
  const filePath = path.join(outputRoot, fileName);

  const result = await generateImageWithResponses({
    ...options,
    imageModel,
  });

  saveBase64Png(result.imageBase64, filePath);

  return {
    model: imageModel,
    url: `${publicBasePath}/${fileName}`,
    filePath,
  };
}
