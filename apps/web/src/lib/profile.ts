/** Display-name rules for the signed-in user's profile. */

export const NAME_MAX = 80;

export type NameCheck = { ok: true; value: string } | { ok: false; error: string };

export function validateDisplayName(raw: unknown): NameCheck {
  if (typeof raw !== "string") return { ok: false, error: "Enter your name." };
  const value = raw.replace(/\s+/g, " ").trim();
  if (value.length < 2) return { ok: false, error: "Your name needs at least 2 characters." };
  if (value.length > NAME_MAX) return { ok: false, error: `Keep your name to ${NAME_MAX} characters.` };
  if (/[<>\p{Cc}]/u.test(value)) return { ok: false, error: "Your name can't contain < > or control characters." };
  return { ok: true, value };
}

/** Up to two initials from words that start with a letter ("Riley Reviewer (training)" -> "RR"). */
export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter((w) => /^\p{L}/u.test(w))
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join("");
