import { BorrowError, repayLoan, type RepayInput } from "@/lib/server/borrow";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    return Response.json(await repayLoan((await req.json()) as RepayInput));
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: e instanceof BorrowError ? e.status : 500 });
  }
}
