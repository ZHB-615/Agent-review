import { NextResponse } from "next/server";
import { getEngineAdapter } from "@/lib/engines";

export async function GET(_req: Request, { params }: { params: Promise<{ engine: string }> }) {
  try {
    const { engine } = await params;
    const adapter = getEngineAdapter(engine);
    const agents = await adapter.getAgents();
    return NextResponse.json({ engineId: adapter.id, agents });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || "Failed to load engine agents" }, { status: 500 });
  }
}
