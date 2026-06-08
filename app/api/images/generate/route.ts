import { NextResponse } from "next/server";
import { handleGenerateImageRequest } from "@/lib/openai-image-api";
import type { ImageBackground, ImageOutputFormat, ImageQuality, ImageSize } from "@/lib/openai-image-client";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const prompt = String(body.prompt || "");
    if (!prompt.trim()) {
      return NextResponse.json({ ok: false, error: "Image prompt is required." }, { status: 400 });
    }

    const result = await handleGenerateImageRequest({
      prompt,
      responseModel: optionalString(body.responseModel),
      imageModel: optionalString(body.imageModel),
      size: optionalString(body.size) as ImageSize | undefined,
      quality: optionalString(body.quality) as ImageQuality | undefined,
      outputFormat: optionalString(body.outputFormat) as ImageOutputFormat | undefined,
      background: optionalString(body.background) as ImageBackground | undefined,
    });

    return NextResponse.json({ ok: true, ...result });
  } catch (err: any) {
    const message = err?.message || "Image generation failed.";
    const status = message.includes("OPENAI_API_KEY") ? 500 : 502;
    return NextResponse.json({ ok: false, error: message }, { status });
  }
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
