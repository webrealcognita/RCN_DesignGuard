"use client";

import Box from "@mui/material/Box";
import Snackbar from "@mui/material/Snackbar";
import { useCallback, useState } from "react";
import Icon from "./Icon";

export type ToastMessage = { text: string; tone?: "success" | "error" };

/** `const [toast, show] = useToast()` then render `{toast}` once and call `show("Saved")`. */
export function useToast() {
  const [msg, setMsg] = useState<(ToastMessage & { key: number }) | null>(null);
  const show = useCallback((text: string, tone: ToastMessage["tone"] = "success") => setMsg({ text, tone, key: Date.now() }), []);
  const node = (
    <Snackbar
      key={msg?.key}
      open={!!msg}
      autoHideDuration={msg?.tone === "error" ? 8000 : 4500}
      onClose={(_e, reason) => {
        if (reason !== "clickaway") setMsg(null);
      }}
      anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
    >
      <Box
        role={msg?.tone === "error" ? "alert" : "status"}
        sx={{
          display: "flex", alignItems: "center", gap: 1.25, px: 2, py: 1.5, borderRadius: "12px", maxWidth: "min(520px, calc(100vw - 32px))",
          bgcolor: "var(--toast)", color: "var(--toast-text)", fontSize: 14, fontWeight: 600, lineHeight: 1.45,
          boxShadow: "0 18px 40px rgba(7,23,28,.28)",
        }}
      >
        {/* Mid-tone icon colours: the toast is dark in light mode and light in dark mode. */}
        <Box sx={{ color: msg?.tone === "error" ? "#E5484D" : "#00A59E", display: "grid" }}>
          <Icon name={msg?.tone === "error" ? "alert" : "checkCircle"} size={18} strokeWidth={2.1} />
        </Box>
        {msg?.text}
      </Box>
    </Snackbar>
  );
  return [node, show] as const;
}
