import { NextResponse } from "next/server";
import { GET as getAgentActivity } from "@/app/api/agent-activity/route";
import { buildTaskBoardData } from "@/lib/agent-activity-summary";
import { getEngineAdapter, normalizeEngineId } from "@/lib/engines";
import { buildHermesTaskBoard } from "@/lib/hermes-deep-features";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(req: Request) {
  const engine = normalizeEngineId(new URL(req.url).searchParams.get("engine"));
  if (engine !== "openclaw") {
    const adapter = getEngineAdapter(engine);
    return NextResponse.json({ engineId: engine, source: "runtime-sessions", ...buildHermesTaskBoard(await adapter.getAgents()) }, {
      headers: { "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0" },
    });
  }
  const response = await getAgentActivity(new Request("http://localhost/api/agent-activity?engine=openclaw"));
  const payload = await response.json();
  const agents = Array.isArray(payload?.agents) ? payload.agents : [];
  return NextResponse.json({ engineId: engine, ...buildTaskBoardData(agents) }, {
    headers: { "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0" },
  });
}
