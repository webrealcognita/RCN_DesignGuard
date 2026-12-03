const DEFAULT_NEXT = "/jobs";

export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return DEFAULT_NEXT;
  if (next.startsWith("/signin")) return DEFAULT_NEXT;
  return next;
}
