import { NextResponse } from "next/server";
import { eventsAuthError, isConsumer, markHandled, parseId } from "@/lib/events";

export const dynamic = "force-dynamic";

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

/** POST /api/events/handled {consumer, ids: [id, ...]} (Authorization: Bearer EVENTS_API_TOKEN). */
export async function POST(req: Request) {
  const auth = eventsAuthError(req);
  if (auth === 503) return fail("The events feed is not configured.", 503);
  if (auth === 401) return fail("Wrong or missing events token.", 401);
  let body: { consumer?: unknown; ids?: unknown };
  try { body = await req.json(); } catch { return fail("Send JSON.", 400); }
  if (!isConsumer(body.consumer)) return fail("consumer must be a short lowercase name.", 400);
  if (!Array.isArray(body.ids) || body.ids.length === 0 || body.ids.length > 500) return fail("ids: 1-500 event ids.", 400);
  const ids = body.ids.map(parseId);
  if (ids.some((i) => i === null)) return fail("ids: 1-500 event ids.", 400);
  return NextResponse.json({ marked: await markHandled(body.consumer, ids as bigint[]) });
}
