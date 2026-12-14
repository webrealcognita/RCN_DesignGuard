import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";

/**
 * Events feed for RDMS: job events the modules publish (`core.events`, written by `moduleAudit`). RDMS reads
 * with the events token and marks what it has handled; `handled_by` keeps one name per consumer.
 * No sign-in session: a server-to-server feed, off until EVENTS_API_TOKEN is set.
 */
export type FeedEvent = { id: string; type: string; job_ref: string; payload: unknown; created_at: string };

const CONSUMER = /^[a-z0-9][a-z0-9._-]{0,39}$/;
export const isConsumer = (v: unknown): v is string => typeof v === "string" && CONSUMER.test(v);

const digest = (v: string) => createHash("sha256").update(v).digest();

/** null when the caller may read the feed, else the status to answer with (503 off, 401 wrong token). */
export function eventsAuthError(req: Request): 401 | 503 | null {
  const token = process.env.EVENTS_API_TOKEN ?? "";
  if (token.length < 16) return 503;
  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  return timingSafeEqual(digest(given), digest(token)) ? null : 401;
}

/** Events after `after` (an id), oldest first; with `consumer`, only those it has not marked handled. */
export async function eventFeed(after: bigint, limit: number, consumer?: string): Promise<FeedEvent[]> {
  const rows = await db.event.findMany({
    where: { id: { gt: after }, ...(consumer ? { NOT: { handledBy: { has: consumer } } } : {}) },
    orderBy: { id: "asc" },
    take: limit,
  });
  return rows.map((r) => ({
    id: r.id.toString(), type: r.type, job_ref: r.jobRef, payload: r.payload, created_at: r.createdAt.toISOString(),
  }));
}

/** Mark events handled by `consumer`; returns how many were newly marked. */
export async function markHandled(consumer: string, ids: bigint[]): Promise<number> {
  const { count } = await db.event.updateMany({
    where: { id: { in: ids }, NOT: { handledBy: { has: consumer } } },
    data: { handledBy: { push: consumer } },
  });
  return count;
}

/** Parse a decimal id ("0" … 19 digits); null when it is not one. */
export function parseId(v: unknown): bigint | null {
  if (typeof v === "number" && Number.isSafeInteger(v) && v >= 0) return BigInt(v);
  if (typeof v === "string" && /^\d{1,19}$/.test(v)) return BigInt(v);
  return null;
}
