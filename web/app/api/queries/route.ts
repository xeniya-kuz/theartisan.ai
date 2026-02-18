import { queryBuiltinQueries } from "@/server/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const queries = queryBuiltinQueries();
    return Response.json({ queries });
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : String(err), queries: [] },
      { status: 500 },
    );
  }
}
