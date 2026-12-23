import { describe, expect, it } from "vitest";
import { rapidIssueText } from "@/lib/rapidIssues";

describe("rapidIssueText", () => {
  it("counts missing figures instead of listing every one", () => {
    const issues = ["Garage area", "Roof pitch", "Kitchens", "Laundries"].map((x) => `Missing/invalid ${x}`);
    expect(rapidIssueText([...issues, "Missing/invalid rate: Roof structure"])).toBe(
      "Not priced yet. Still to enter: 4 option inputs (Garage area, Roof pitch, Kitchens and 1 more) and 1 element rate (Roof structure).",
    );
  });

  it("keeps every other issue", () => {
    expect(rapidIssueText(["Whole count required: Kitchens", "Facade and opening areas do not reconcile."])).toBe(
      "Whole count required: Kitchens. Facade and opening areas do not reconcile.",
    );
    expect(rapidIssueText([])).toBe("");
  });
});
