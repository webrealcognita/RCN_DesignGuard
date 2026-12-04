import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => undefined }) }));

import DesignGuardPanel from "@/components/designguard/DesignGuardPanel";

type Props = ComponentProps<typeof DesignGuardPanel>;
const render = (props: Partial<Props>) =>
  renderToStaticMarkup(
    createElement(DesignGuardPanel, { jobRef: "A1-0001-26", files: [], results: null, canAssess: true, ...props } as Props),
  );

test("a load error shows an error alert, never the empty state", () => {
  const html = render({ loadError: true });
  expect(html).toContain("Could not load DesignGuard data. Try again shortly.");
  expect(html).toContain('role="alert"');
  expect(html).not.toContain("No drawings uploaded yet.");
});

test("no files and no load error shows the empty state", () => {
  const html = render({});
  expect(html).toContain("No drawings uploaded yet.");
  expect(html).not.toContain("Could not load DesignGuard data");
});
