import { querySource } from "@/server/queries";

export const runtime = "nodejs";

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const file = searchParams.get("file");
    if (!file) {
      return Response.json(
        { error: "Missing required query param: file" },
        { status: 400 },
      );
    }
    const row = querySource(file);
    return Response.json(row);
  } catch (e) {
    const message = e instanceof Error ? e.message : "Unknown error";
    return Response.json({ error: message }, { status: 500 });
  }
}

