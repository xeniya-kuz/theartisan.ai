import { querySymbolSearch } from "@/server/queries";

export const runtime = "nodejs";

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const pattern = searchParams.get("pattern");
    if (!pattern) {
      return Response.json(
        { error: "Missing required query param: pattern" },
        { status: 400 },
      );
    }
    const rows = querySymbolSearch(pattern);
    return Response.json({ rows });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Unknown error";
    return Response.json({ error: message }, { status: 500 });
  }
}

