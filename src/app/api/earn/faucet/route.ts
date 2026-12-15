import { EarnError, earnFaucet } from "@/lib/server/earn";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const { address } = (await req.json().catch(() => ({}))) as { address?: string };
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
    return Response.json({ ok: true, ...(await earnFaucet(address ?? "", ip)) });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: e instanceof EarnError ? e.status : 500 });
  }
}
