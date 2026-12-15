import Button, { type ButtonProps } from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import type { ElementType } from "react";

/** danger = solid red, for the confirming click; dangerSoft = red outline, for the button that opens the confirmation. */
export type AppButtonVariant = "primary" | "secondary" | "danger" | "dangerSoft";

export type AppButtonProps = Omit<ButtonProps, "variant" | "size" | "color"> & {
  variant?: AppButtonVariant;
  /** small = 36px, medium = 44px. */
  size?: "small" | "medium";
  /** Shows a spinner in place of the start icon and disables the button. */
  loading?: boolean;
  component?: ElementType;
  target?: string;
  rel?: string;
};

const lift = {
  transform: "translateY(-1px)",
};

const VARIANTS = {
  primary: {
    color: "#fff",
    border: "1px solid transparent",
    background: "linear-gradient(135deg, var(--teal), var(--teal-dark))",
    boxShadow: "0 1px 0 rgba(255,255,255,.18) inset, 0 10px 24px -10px color-mix(in srgb, var(--teal) 75%, transparent)",
    "&:hover": {
      ...lift,
      background: "linear-gradient(135deg, var(--teal), var(--teal-dark))",
      filter: "brightness(1.07)",
      boxShadow: "0 1px 0 rgba(255,255,255,.18) inset, 0 14px 28px -10px color-mix(in srgb, var(--teal) 85%, transparent)",
    },
    "&.Mui-disabled": { color: "#fff", background: "linear-gradient(135deg, var(--teal), var(--teal-dark))", opacity: 0.55 },
  },
  secondary: {
    color: "var(--heading)",
    border: "1px solid var(--border-strong)",
    background: "var(--surface)",
    boxShadow: "0 1px 2px rgba(7,23,28,.05)",
    "&:hover": {
      ...lift,
      color: "var(--link)",
      borderColor: "color-mix(in srgb, var(--link) 55%, var(--border-strong))",
      background: "color-mix(in srgb, var(--link) 6%, var(--surface))",
      boxShadow: "0 6px 16px rgba(7,23,28,.08)",
    },
    "&.Mui-disabled": { color: "var(--muted)", borderColor: "var(--border)", opacity: 0.6 },
  },
  danger: {
    color: "#fff",
    border: "1px solid transparent",
    background: "linear-gradient(180deg, #E5484D 0%, #C9302C 55%, #B42318 100%)",
    boxShadow: "0 1px 0 rgba(255,255,255,.18) inset, 0 10px 22px -10px rgba(180,35,24,.6)",
    "&:hover": {
      ...lift,
      background: "linear-gradient(180deg, #E5484D 0%, #C9302C 55%, #B42318 100%)",
      filter: "brightness(1.06)",
      boxShadow: "0 1px 0 rgba(255,255,255,.18) inset, 0 14px 26px -10px rgba(180,35,24,.7)",
    },
    "&.Mui-disabled": { color: "#fff", opacity: 0.55 },
  },
  dangerSoft: {
    color: "var(--fail)",
    border: "1px solid var(--fail-line)",
    background: "var(--surface)",
    boxShadow: "0 1px 2px rgba(7,23,28,.05)",
    "&:hover": {
      ...lift,
      borderColor: "color-mix(in srgb, var(--fail) 55%, var(--fail-line))",
      background: "var(--fail-bg)",
      boxShadow: "0 6px 16px -6px color-mix(in srgb, var(--fail) 35%, transparent)",
    },
    "&.Mui-disabled": { color: "var(--fail)", borderColor: "var(--fail-line)", opacity: 0.55 },
  },
} as const;

/** The app's button: sentence case, 36/44px, primary = teal gradient (as the sign-in button), secondary = outlined. */
export default function AppButton({
  variant = "secondary", size = "medium", loading = false, disabled, startIcon, sx, ...rest
}: AppButtonProps) {
  const small = size === "small";
  return (
    <Button
      {...(rest as ButtonProps)}
      disableElevation
      disabled={disabled || loading}
      startIcon={loading ? <CircularProgress size={small ? 14 : 16} thickness={5} sx={{ color: "inherit" }} /> : startIcon}
      sx={[
        {
          minHeight: small ? 36 : 44,
          px: small ? 1.75 : 2.5,
          py: 0,
          borderRadius: small ? "10px" : "12px",
          fontSize: small ? 13.5 : 14.5,
          fontWeight: 700,
          letterSpacing: ".01em",
          lineHeight: 1.2,
          textTransform: "none",
          whiteSpace: "nowrap",
          flex: "none",
          transition: "transform .15s var(--ease), box-shadow .2s var(--ease), filter .2s var(--ease), background-color .2s var(--ease), color .2s var(--ease), border-color .2s var(--ease)",
          "& .MuiButton-startIcon": { mr: 1, ml: -0.25 },
          "& .MuiButton-endIcon": { ml: 1, mr: -0.25, transition: "transform .2s var(--ease)" },
          "&:hover .MuiButton-endIcon": { transform: "translateX(3px)" },
          "&:active": { transform: "translateY(0) scale(.98)" },
          "&.Mui-focusVisible": { outline: "none", boxShadow: "0 0 0 3px color-mix(in srgb, var(--teal) 35%, transparent)" },
        },
        VARIANTS[variant],
        { "&.Mui-disabled": { transform: "none", boxShadow: "none", filter: "none" } },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    />
  );
}
