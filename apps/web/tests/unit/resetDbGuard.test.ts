import { expect, test } from "vitest";
import { assertTestDatabase } from "../setup/resetDb";

test("name guard refuses non-test databases", () => {
  expect(() => assertTestDatabase("postgresql://u:p@127.0.0.1:5433/rcn")).toThrow(/Refusing to reset database rcn:/);
});

test("name guard accepts *_test and *_e2e", () => {
  expect(assertTestDatabase("postgresql://u:p@127.0.0.1:5433/rcn_test")).toBe("rcn_test");
  expect(assertTestDatabase("postgresql://u:p@127.0.0.1:5433/rcn_e2e")).toBe("rcn_e2e");
});
