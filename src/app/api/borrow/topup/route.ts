import { BorrowError, topUpLoan, type TopUpInput } from "@/lib/server/borrow";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    return Response.json(await topUpLoan((await req.json()) as TopUpInput));
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: e instanceof BorrowError ? e.status : 500 });
  }
}
