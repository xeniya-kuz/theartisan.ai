import { queryFunctionDetail } from "@/server/queries";

export const runtime = "nodejs";

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    if (!id) {
      return Response.json(
        { error: "Missing required query param: id" },
        { status: 400 },
      );
    }
    const row = queryFunctionDetail(id);
    return Response.json(row);
  } catch (e) {
    const message = e instanceof Error ? e.message : "Unknown error";
    return Response.json({ error: message }, { status: 500 });
  }
}

