import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";

export async function audit(
  action: string,
  o: { userId?: string; jobRef?: string; detail?: Prisma.InputJsonValue } = {},
): Promise<void> {
  await db.auditLog.create({ data: { action, userId: o.userId, jobRef: o.jobRef, detail: o.detail } });
}
