import { NextResponse } from "next/server";
import { eventFeed, eventsAuthError, isConsumer, parseId } from "@/lib/events";

export const dynamic = "force-dynamic";

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

/** GET /api/events/feed?after=<id>&limit=<1-500>&consumer=<name> (Authorization: Bearer EVENTS_API_TOKEN). */
export async function GET(req: Request) {
  const auth = eventsAuthError(req);
  if (auth === 503) return fail("The events feed is not configured.", 503);
  if (auth === 401) return fail("Wrong or missing events token.", 401);
  const q = new URL(req.url).searchParams;
  const after = parseId(q.get("after") ?? "0");
  if (after === null) return fail("after must be an event id.", 400);
  const limit = Number(q.get("limit") ?? "100");
  if (!Number.isInteger(limit) || limit < 1 || limit > 500) return fail("limit must be 1-500.", 400);
  const consumer = q.get("consumer") ?? undefined;
  if (consumer !== undefined && !isConsumer(consumer)) return fail("consumer must be a short lowercase name.", 400);
  const events = await eventFeed(after, limit, consumer);
  return NextResponse.json({ events, next_after: events.at(-1)?.id ?? after.toString() });
}
