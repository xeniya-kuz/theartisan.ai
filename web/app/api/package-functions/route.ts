import { queryFunctionsByPackage } from "@/server/queries";

export const runtime = "nodejs";

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const pkg = searchParams.get("package");
    if (!pkg) {
      return Response.json({ error: "Missing required query param: package" }, { status: 400 });
    }
    const functions = queryFunctionsByPackage(pkg);
    return Response.json({ functions });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Unknown error";
    return Response.json({ error: message }, { status: 500 });
  }
}
