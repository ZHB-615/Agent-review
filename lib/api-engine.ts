import { normalizeEngineId, type EngineId } from "./engines";

export async function engineFromRequest(req?: Request): Promise<EngineId> {
  if (!req) return "openclaw";
  try {
    const url = new URL(req.url);
    const queryEngine = url.searchParams.get("engine");
    if (queryEngine) return normalizeEngineId(queryEngine);
  } catch {}

  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD") return "openclaw";

  try {
    const body = await req.clone().json();
    return normalizeEngineId(body?.engine);
  } catch {
    return "openclaw";
  }
}
