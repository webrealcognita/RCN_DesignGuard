import Box from "@mui/material/Box";
import type { ReactNode } from "react";
import type { TagTone } from "@/lib/dgFormat";
import type { Status } from "@/lib/dgTypes";

export type { TagTone };

/** Pill in a DesignGuard status colour (CSS variables, so light and dark both read). */
export function Tag({ tone, children, title }: { tone: TagTone; children: ReactNode; title?: string }) {
  const neutral = tone === "neutral";
  return (
    <Box
      component="span"
      title={title}
      sx={{
        display: "inline-flex", alignItems: "center", gap: 0.75, height: 24, px: 1.25, borderRadius: 999, flex: "none",
        fontSize: 12, fontWeight: 700, letterSpacing: ".02em", lineHeight: 1, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums",
        color: neutral ? "var(--muted)" : `var(--${tone})`,
        bgcolor: neutral ? "var(--chip)" : `var(--${tone}-bg)`,
        boxShadow: neutral ? "inset 0 0 0 1px var(--border)" : `inset 0 0 0 1px color-mix(in srgb, var(--${tone}) 18%, transparent)`,
      }}
    >
      {children}
    </Box>
  );
}

/** FAIL / REVIEW / VERIFY / PASS, optionally with a count ("FAIL 3"). */
export default function StatusTag({ status, count }: { status: Status; count?: number }) {
  return (
    <Tag tone={status.toLowerCase() as TagTone}>
      {status}
      {count !== undefined && (
        <>
          {" "}
          <Box component="span" sx={{ fontWeight: 800 }}>
            {count}
          </Box>
        </>
      )}
    </Tag>
  );
}
