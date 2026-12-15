import Box from "@mui/material/Box";
import type { ReactNode } from "react";

/** Outlined field look from the sign-in form (SignInForm.tsx), at the 44px control height. */
export const fieldSx = {
  height: 44,
  width: "100%",
  minWidth: 0,
  borderRadius: "12px",
  bgcolor: "var(--subtle)",
  fontSize: 15,
  color: "var(--text)",
  transition: "box-shadow .2s var(--ease), background-color .2s var(--ease)",
  "& .MuiOutlinedInput-notchedOutline": { borderColor: "var(--border)", transition: "border-color .2s var(--ease)" },
  "&:hover .MuiOutlinedInput-notchedOutline": { borderColor: "var(--border-strong)" },
  "&.Mui-focused": { bgcolor: "var(--surface)", boxShadow: "0 0 0 4px color-mix(in srgb, var(--teal) 14%, transparent)" },
  "&.Mui-focused .MuiOutlinedInput-notchedOutline": { borderColor: "var(--teal)", borderWidth: "1.5px" },
  "&.Mui-disabled": { bgcolor: "var(--subtle)", opacity: 0.7 },
  "& input": { py: 0, height: "100%" },
  "& input::placeholder": { color: "var(--muted)", opacity: 0.7 },
  "& .MuiSelect-select": { display: "flex", alignItems: "center", minWidth: 0, py: 0, height: "100% !important" },
  "& .MuiSelect-icon": { color: "var(--muted)", right: 12, top: "50%", transform: "translateY(-50%)", transition: "transform .2s var(--ease)" },
  "& .MuiSelect-iconOpen": { transform: "translateY(-50%) rotate(180deg)" },
  "& .MuiSelect-select.MuiOutlinedInput-input": { pr: 5 },
};

const CHEVRON = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%236B7C80' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E")`;

/** The same field look on a plain <input> or <select>, for forms that work without JavaScript (GET search forms). */
export const nativeFieldSx = {
  height: 44,
  width: "100%",
  minWidth: 0,
  px: 1.75,
  borderRadius: "12px",
  border: "1px solid var(--border)",
  bgcolor: "var(--subtle)",
  color: "var(--text)",
  font: "inherit",
  fontSize: 15,
  outline: "none",
  transition: "border-color .2s var(--ease), box-shadow .2s var(--ease), background-color .2s var(--ease)",
  "&:hover": { borderColor: "var(--border-strong)" },
  "&:focus": { bgcolor: "var(--surface)", borderColor: "var(--teal)", boxShadow: "0 0 0 4px color-mix(in srgb, var(--teal) 14%, transparent)" },
  "&::placeholder": { color: "var(--muted)", opacity: 0.7 },
  "&:is(select)": {
    appearance: "none", pr: 5, cursor: "pointer", textOverflow: "ellipsis",
    backgroundImage: CHEVRON, backgroundRepeat: "no-repeat", backgroundPosition: "right 14px center", backgroundSize: "18px",
  },
} as const;

/** Select whose chosen value wraps onto a second line instead of being cut off; one line keeps the 44px height. */
export const wrapSelectSx = {
  ...fieldSx,
  height: "auto",
  minHeight: 44,
  // Doubled class: outranks MUI's own `.MuiSelect-select` nowrap/ellipsis rule, which is inserted later.
  "& .MuiSelect-select.MuiSelect-select": {
    display: "flex", alignItems: "center", minWidth: 0, py: "10px", lineHeight: 1.4,
    height: "auto !important", minHeight: 0, whiteSpace: "normal", overflowWrap: "anywhere",
  },
};

/** Menu paper for MUI Select, matching the card surface. */
export const menuProps = {
  PaperProps: {
    sx: {
      mt: 0.75, borderRadius: "12px", border: "1px solid var(--border)", bgcolor: "var(--surface)", backgroundImage: "none",
      boxShadow: "0 2px 6px rgba(7,23,28,.08), 0 24px 48px rgba(7,23,28,.16)", maxHeight: 360,
      "& .MuiMenuItem-root": {
        mx: 0.75, my: 0.25, px: 1.25, borderRadius: "8px", fontSize: 14.5, minHeight: 40, whiteSpace: "normal",
        "&.Mui-selected": { bgcolor: "color-mix(in srgb, var(--teal) 10%, transparent)", fontWeight: 600 },
        "&.Mui-selected:hover, &:hover": { bgcolor: "color-mix(in srgb, var(--teal) 7%, transparent)" },
      },
    },
  },
};

/** Field label (13px, 650) above the control, as on the sign-in form. */
export function FieldLabel({ id, htmlFor, children }: { id?: string; htmlFor?: string; children: ReactNode }) {
  return (
    <Box
      component="label"
      id={id}
      htmlFor={htmlFor}
      sx={{ fontSize: 13, fontWeight: 650, letterSpacing: ".01em", color: "var(--heading)", lineHeight: 1.4 }}
    >
      {children}
    </Box>
  );
}

/** Label + control (+ hint) stacked with 8px rhythm. */
export function FormField({ id, label, hint, children }: { id: string; label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <Box sx={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 1, alignContent: "start", minWidth: 0 }}>
      <FieldLabel id={`${id}-label`} htmlFor={id}>{label}</FieldLabel>
      {children}
      {hint && <Box sx={{ fontSize: 12.5, color: "var(--muted)", lineHeight: 1.45 }}>{hint}</Box>}
    </Box>
  );
}
