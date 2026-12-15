import { expect, test } from "vitest";
import { checkUploads, formatBytes } from "@/lib/qgFiles";

const f = (name: string, mb = 1) => ({ name, size: mb * 1024 * 1024 });

test("valid set passes", () => {
  expect(checkUploads([f("A.pdf"), f("plan.PNG"), f("boq.xlsx"), f("s.csv"), f("x.jpeg")])).toBeNull();
});

test("count, size, type and duplicate names are refused with a sentence", () => {
  expect(checkUploads([])).toMatch(/at least one/);
  expect(checkUploads(Array.from({ length: 13 }, (_, i) => f(`${i}.pdf`)))).toMatch(/at most 12/);
  expect(checkUploads([f("full_set.pdf", 100)])).toBeNull();
  expect(checkUploads([f("big.pdf", 101)])).toMatch(/larger than 100 MB/);
  expect(checkUploads([f("a.pdf", 100), f("b.pdf", 100), f("c.pdf", 100), f("d.pdf", 1)])).toMatch(/larger than 300 MB together/);
  expect(checkUploads([f("tool.exe")])).toMatch(/only PDF/);
  expect(checkUploads([f("noext")])).toMatch(/only PDF/);
  expect(checkUploads([f("A.pdf"), f("a.pdf")])).toMatch(/Two files are named a\.pdf/);
  expect(checkUploads([{ name: "e.pdf", size: 0 }])).toMatch(/empty/);
});

test("formatBytes", () => {
  expect(formatBytes(512)).toBe("512 B");
  expect(formatBytes(2048)).toBe("2 KB");
  expect(formatBytes(5 * 1024 * 1024)).toBe("5.0 MB");
});
