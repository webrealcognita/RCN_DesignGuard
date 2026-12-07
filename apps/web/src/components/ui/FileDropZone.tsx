"use client";

import Box from "@mui/material/Box";
import { useRef, useState, type DragEvent } from "react";
import Icon from "./Icon";

/**
 * Styled file picker: drop files on it, click it, or Tab to it and press Enter/Space (the real file input sits
 * inside, visually hidden but focusable, so the picker stays keyboard and screen-reader accessible).
 */
export default function FileDropZone({
  accept, multiple = false, disabled = false, onFiles,
  label = "Drop PDF or DXF here, or browse",
  inputLabel = label,
  hint,
}: {
  accept: string;
  multiple?: boolean;
  disabled?: boolean;
  onFiles: (files: File[]) => void;
  label?: string;
  /** Accessible name of the file input. */
  inputLabel?: string;
  hint?: string;
}) {
  const [over, setOver] = useState(false);
  const depth = useRef(0);
  const [lead, link] = label.includes("browse") ? [label.replace(/browse$/, ""), "browse"] : [label, ""];

  const stop = (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <Box
      component="label"
      data-over={over || undefined}
      onDragEnter={(e: DragEvent) => {
        stop(e);
        if (disabled) return;
        depth.current += 1;
        setOver(true);
      }}
      onDragOver={(e: DragEvent) => {
        stop(e);
        if (!disabled) e.dataTransfer.dropEffect = "copy";
      }}
      onDragLeave={(e: DragEvent) => {
        stop(e);
        depth.current = Math.max(0, depth.current - 1);
        if (depth.current === 0) setOver(false);
      }}
      onDrop={(e: DragEvent) => {
        stop(e);
        depth.current = 0;
        setOver(false);
        if (disabled) return;
        const files = Array.from(e.dataTransfer.files);
        if (files.length) onFiles(multiple ? files : files.slice(0, 1));
      }}
      sx={{
        position: "relative", display: "grid", justifyItems: "center", gap: 1, textAlign: "center",
        px: { xs: 2, sm: 4 }, py: { xs: 3.5, sm: 4.5 }, borderRadius: "14px", cursor: disabled ? "not-allowed" : "pointer",
        border: "1.5px dashed var(--border-strong)", bgcolor: "var(--subtle)",
        opacity: disabled ? 0.6 : 1,
        transition: "border-color .2s var(--ease), background-color .2s var(--ease), box-shadow .2s var(--ease), transform .2s var(--ease)",
        "&:hover": disabled ? {} : { borderColor: "var(--link)", bgcolor: "color-mix(in srgb, var(--link) 5%, var(--subtle))" },
        "&[data-over]": {
          borderColor: "var(--link)", bgcolor: "var(--teal-soft)", transform: "scale(1.005)",
          boxShadow: "0 0 0 4px color-mix(in srgb, var(--link) 12%, transparent)",
        },
        "&:focus-within": {
          borderColor: "var(--teal)", borderStyle: "solid",
          boxShadow: "0 0 0 4px color-mix(in srgb, var(--teal) 16%, transparent)",
        },
        "&:hover .dz-icon, &[data-over] .dz-icon": { transform: "translateY(-2px)" },
      }}
    >
      <input
        type="file"
        accept={accept}
        multiple={multiple}
        disabled={disabled}
        aria-label={inputLabel}
        onChange={(e) => {
          const files = Array.from(e.currentTarget.files ?? []);
          e.currentTarget.value = "";
          if (files.length) onFiles(files);
        }}
        style={{
          position: "absolute", width: 1, height: 1, padding: 0, margin: -1, overflow: "hidden",
          clip: "rect(0 0 0 0)", whiteSpace: "nowrap", border: 0, opacity: 0,
        }}
      />
      <Box
        className="dz-icon"
        sx={{
          width: 48, height: 48, borderRadius: "14px", display: "grid", placeItems: "center", color: "#fff", mb: 0.5,
          background: "linear-gradient(135deg, var(--teal), var(--teal-dark))",
          boxShadow: "0 1px 0 rgba(255,255,255,.18) inset, 0 10px 22px -10px color-mix(in srgb, var(--teal) 80%, transparent)",
          transition: "transform .25s var(--spring)",
        }}
      >
        <Icon name="upload" size={22} strokeWidth={2} />
      </Box>
      <Box sx={{ fontSize: 15, fontWeight: 650, color: "var(--heading)" }}>
        {lead}
        {link && (
          <Box component="span" sx={{ color: "var(--link)", textDecoration: "underline", textUnderlineOffset: "3px", textDecorationThickness: "1.5px" }}>
            {link}
          </Box>
        )}
      </Box>
      {hint && <Box sx={{ fontSize: 13, color: "var(--muted)", maxWidth: "60ch" }}>{hint}</Box>}
    </Box>
  );
}
