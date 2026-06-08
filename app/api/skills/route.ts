import { NextResponse } from "next/server";
import { normalizeEngineId } from "@/lib/engines";
import { listHermesSkills } from "@/lib/hermes-deep-features";
import { listOpenclawSkills } from "@/lib/openclaw-skills";

export async function GET(request: Request) {
  try {
    const engine = normalizeEngineId(new URL(request.url).searchParams.get("engine"));
    if (engine !== "openclaw") {
      return NextResponse.json(listHermesSkills());
    }
    return NextResponse.json(listOpenclawSkills());
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
