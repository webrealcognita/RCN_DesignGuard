"use client";

import { getInitColorSchemeScript } from "@mui/material/styles";

// Client component: getInitColorSchemeScript cannot be called from a server component.
export default function InitColorScheme() {
  return getInitColorSchemeScript({ attribute: "data-theme", defaultMode: "system", modeStorageKey: "dg_theme" });
}
