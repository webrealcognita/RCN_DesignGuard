import { describe, expect, it } from "vitest";
import { kpiCols, kpiGridSx } from "@/components/ui/KpiTile";

describe("kpiCols", () => {
  it("fits a row that is wide enough in one line", () => {
    expect(kpiCols(5, 5)).toBe(5);
    expect(kpiCols(3, 7)).toBe(3);
  });

  it("balances rows so no tile sits alone", () => {
    expect(kpiCols(7, 5)).toBe(4); // 4 + 3, not 5 + 2
    expect(kpiCols(6, 5)).toBe(3); // 3 + 3
    expect(kpiCols(4, 3)).toBe(2); // 2 + 2, not 3 + 1
    expect(kpiCols(5, 3)).toBe(3); // 3 + 2
  });

  it("phones hold two a row", () => {
    expect(kpiCols(5, 2)).toBe(2);
    expect(kpiCols(1, 2)).toBe(1);
  });

  it("never returns zero columns", () => {
    expect(kpiCols(0, 5)).toBe(1);
  });
});

describe("kpiGridSx", () => {
  it("gives every breakpoint a column count", () => {
    expect(kpiGridSx(7).gridTemplateColumns).toEqual({
      xs: "repeat(2, minmax(0, 1fr))",
      sm: "repeat(3, minmax(0, 1fr))",
      lg: "repeat(4, minmax(0, 1fr))",
      xl: "repeat(7, minmax(0, 1fr))",
    });
  });
});
