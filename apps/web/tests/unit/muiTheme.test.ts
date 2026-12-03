import { expect, test } from "vitest";
import { theme } from "@/theme/muiTheme";

test("palette maps DesignGuard tokens", () => {
  const l = theme.colorSchemes.light!.palette;
  const d = theme.colorSchemes.dark!.palette;
  expect(l.primary.main).toBe("#00776F");
  expect(d.primary.main).toBe("#3DDBB0");
  expect(l.error.main).toBe("#B42318");
  expect(d.error.main).toBe("#FF8A7A");
  // styles.css "softer light mode" block (later :root) overrides the first --ground (#F3F6F5).
  expect(l.background.default).toBe("#ECF1EF");
  expect(d.background.paper).toBe("#10252B");
});
