import { isG } from "@/lib/config";
import { borrowOverview } from "@/lib/server/borrow";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const address = new URL(req.url).searchParams.get("address");
  return Response.json(await borrowOverview(address && isG(address) ? address : null));
}
