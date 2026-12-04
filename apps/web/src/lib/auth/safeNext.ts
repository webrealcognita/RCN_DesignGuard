const DEFAULT_NEXT = "/jobs";

export function safeNext(next: unknown): string {
  if (typeof next !== "string") return DEFAULT_NEXT;
  // Control characters (tab/CR/LF are stripped by browsers, turning "/\t/x" into "//x") and backslashes are refused.
  if (/[\x00-\x1F\x7F\\]/.test(next)) return DEFAULT_NEXT;
  if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/signin")) return DEFAULT_NEXT;
  return next;
}
