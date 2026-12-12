import { NextResponse } from "next/server";
import { EngineError } from "@/lib/designguard";
import { err } from "@/lib/dgRoute";
import { CLIENT_TOKEN_RE as TOKEN_RE, qgCall, qgDetail } from "@/lib/qg";

export const dynamic = "force-dynamic";

/** Public (no sign-in): the client's approval link. Token shape is checked here; the engine checks the token itself. */

async function relay(res: Response): Promise<NextResponse> {
  if (!res.ok) return err(await qgDetail(res), res.status);
  return NextResponse.json(await res.json());
}

export async function GET(_req: Request, { params }: { params: { token: string } }) {
  if (!TOKEN_RE.test(params.token)) return err("This approval link is not valid.", 404);
  try {
    return await relay(await qgCall(`/api/client/rounds/${params.token}`, null));
  } catch (e) {
    return e instanceof EngineError ? err("The approval service is not available right now. Try again shortly.", 503) : Promise.reject(e);
  }
}

export async function POST(req: Request, { params }: { params: { token: string } }) {
  if (!TOKEN_RE.test(params.token)) return err("This approval link is not valid.", 404);
  let body: { approved?: unknown; comment?: unknown };
  try {
    body = await req.json();
  } catch {
    return err("Choose approve or request changes.", 400);
  }
  if (typeof body.approved !== "boolean") return err("Choose approve or request changes.", 400);
  const comment = typeof body.comment === "string" ? body.comment.slice(0, 3000) : "";
  try {
    const res = await qgCall(`/api/client/rounds/${params.token}/decision`, null, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ approved: body.approved, comment }),
    });
    return await relay(res);
  } catch (e) {
    return e instanceof EngineError ? err("The approval service is not available right now. Try again shortly.", 503) : Promise.reject(e);
  }
}
