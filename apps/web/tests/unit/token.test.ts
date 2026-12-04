import { beforeEach, describe, expect, test } from "vitest";
import { signSession, verifySession } from "@/lib/auth/token";

beforeEach(() => {
  process.env.SESSION_SECRET = "x".repeat(40);
});

describe("session token", () => {
  test("round trip", async () =>
    expect(await verifySession(await signSession({ sub: "u1", sid: "s1" }))).toMatchObject({ sub: "u1", sid: "s1" }));

  test("expired token rejected", async () =>
    expect(await verifySession(await signSession({ sub: "u1", sid: "s1" }, -10))).toBeNull());

  test("tampered token rejected", async () => {
    const t = await signSession({ sub: "u1", sid: "s1" });
    // Flip a character mid-signature; the final base64url char carries padding bits and may not change the bytes.
    const i = t.lastIndexOf(".") + 6;
    const bad = t.slice(0, i) + (t[i] === "A" ? "B" : "A") + t.slice(i + 1);
    expect(await verifySession(bad)).toBeNull();
  });

  test("other secret rejected", async () => {
    process.env.SESSION_SECRET = "y".repeat(40);
    const t = await signSession({ sub: "u1", sid: "s1" });
    process.env.SESSION_SECRET = "x".repeat(40);
    expect(await verifySession(t)).toBeNull();
  });

  test("undefined -> null", async () => expect(await verifySession(undefined)).toBeNull());

  test("short secret refused", async () => {
    process.env.SESSION_SECRET = "short";
    await expect(signSession({ sub: "u", sid: "s" })).rejects.toThrow("at least 32 characters");
  });
});
