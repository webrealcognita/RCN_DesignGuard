import { expect, test } from "vitest";
import { toSaved } from "@/components/designguard/DetailsStep";
import type { DgDetails } from "@/lib/dgTypes";

const d = (over: Partial<DgDetails>): DgDetails => ({
  council: "", estate: "", client: "", council_other: "", estate_other: "", client_other: "", zone: "", overlays: [],
  density_code: "", drafter: "", revision: "", building_class: "", building_type: "", ...over,
});

test('"Other" is saved as no library plus the typed name; a chosen library drops any typed name', () => {
  expect(toSaved(d({ council: "__other__", council_other: "  Shire of Nowhere ", client: "acme", client_other: "old" })))
    .toMatchObject({ council: "", council_other: "Shire of Nowhere", client: "acme", client_other: "", estate: "", estate_other: "" });
});
