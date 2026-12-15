import { describe, expect, it } from "vitest";
import { pct } from "@/lib/dgAccuracy";

describe("pct", () => {
  it("shows a dash when there is nothing to score", () => expect(pct(0, 0)).toBe("—"));
  it("drops a trailing .0", () => expect(pct(1, 2)).toBe("50%"));
  it("never rounds up to 100% while something is wrong", () => expect(pct(999, 1000)).toBe("99.9%"));
  it("rounds down to one decimal", () => expect(pct(2, 3)).toBe("66.6%"));
});
