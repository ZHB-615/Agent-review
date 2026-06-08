import { NextResponse } from "next/server";
import { listEngineAdapters } from "@/lib/engines";

export async function GET() {
  const adapters = listEngineAdapters();
  const engines = await Promise.all(adapters.map((adapter) => adapter.describe()));
  return NextResponse.json({ engines });
}
