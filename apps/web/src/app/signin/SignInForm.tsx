"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import InputAdornment from "@mui/material/InputAdornment";
import OutlinedInput from "@mui/material/OutlinedInput";
import Stack from "@mui/material/Stack";
import { useState, type ReactNode } from "react";
import { useFormState, useFormStatus } from "react-dom";
import { signInAction, type SignInState } from "./actions";

const ICONS = {
  mail: "M4 6h16v12H4z M4 7l8 6 8-6",
  lock: "M6 11h12v9H6z M8.5 11V8a3.5 3.5 0 0 1 7 0v3",
  eye: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z M12 12m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0",
  eyeOff: "M3 3l18 18 M10.6 5.1A9.6 9.6 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.1 M6.6 6.6C3.8 8.4 2 12 2 12s3.5 7 10 7a9.4 9.4 0 0 0 4.4-1.1 M9.9 9.9a3 3 0 0 0 4.2 4.2",
  arrow: "M5 12h14 M13 6l6 6-6 6",
};

function Icon({ d, size = 18 }: { d: string; size?: number }) {
  return (
    <Box
      component="svg"
      viewBox="0 0 24 24"
      aria-hidden
      sx={{ width: size, height: size, flex: "none", fill: "none", stroke: "currentColor", strokeWidth: 1.9, strokeLinecap: "round", strokeLinejoin: "round" }}
    >
      <path d={d} />
    </Box>
  );
}

const inputSx = {
  height: 50,
  borderRadius: "12px",
  bgcolor: "var(--subtle)",
  fontSize: 15,
  color: "var(--text)",
  transition: "box-shadow .2s var(--ease), background-color .2s var(--ease)",
  "& .MuiOutlinedInput-notchedOutline": { borderColor: "var(--border)", transition: "border-color .2s var(--ease)" },
  "&:hover .MuiOutlinedInput-notchedOutline": { borderColor: "var(--border-strong)" },
  "& .MuiInputAdornment-root": { color: "var(--muted)", transition: "color .2s var(--ease)" },
  "&.Mui-focused": { bgcolor: "var(--surface)", boxShadow: "0 0 0 4px color-mix(in srgb, var(--teal) 14%, transparent)" },
  "&.Mui-focused .MuiOutlinedInput-notchedOutline": { borderColor: "var(--teal)", borderWidth: "1.5px" },
  "&.Mui-focused .MuiInputAdornment-positionStart": { color: "var(--teal)" },
  "& input": { py: 0, height: "100%" },
  "& input::placeholder": { color: "var(--muted)", opacity: 0.7 },
  // Edge's built-in reveal button would duplicate the show/hide toggle.
  "& input::-ms-reveal, & input::-ms-clear": { display: "none" },
  // Browser autofill: keep the theme's field colour instead of the browser's blue.
  "& input:-webkit-autofill": {
    WebkitBoxShadow: "0 0 0 100px var(--subtle) inset",
    WebkitTextFillColor: "var(--text)",
    caretColor: "var(--text)",
    borderRadius: 0,
    transition: "background-color 9999s ease-out",
  },
  "&.Mui-focused input:-webkit-autofill": { WebkitBoxShadow: "0 0 0 100px var(--surface) inset" },
};

function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <Box sx={{ display: "grid", gap: "8px" }}>
      <Box component="label" htmlFor={id} sx={{ fontSize: 13, fontWeight: 650, letterSpacing: ".01em", color: "var(--heading)" }}>
        {label}
      </Box>
      {children}
    </Box>
  );
}

function Submit() {
  const { pending } = useFormStatus();
  return (
    <Button
      type="submit"
      variant="contained"
      disableElevation
      disabled={pending}
      endIcon={pending ? undefined : <Icon d={ICONS.arrow} size={18} />}
      sx={{
        mt: 1, minHeight: 52, borderRadius: "12px", fontSize: 15.5, fontWeight: 700, letterSpacing: ".01em", textTransform: "none",
        color: "#fff", background: "linear-gradient(135deg, var(--teal), var(--teal-dark))",
        boxShadow: "0 1px 0 rgba(255,255,255,.18) inset, 0 10px 24px -8px color-mix(in srgb, var(--teal) 70%, transparent)",
        transition: "transform .15s var(--ease), box-shadow .2s var(--ease), filter .2s var(--ease)",
        "& .MuiButton-endIcon": { transition: "transform .2s var(--ease)" },
        "&:hover": {
          background: "linear-gradient(135deg, var(--teal), var(--teal-dark))", filter: "brightness(1.06)", transform: "translateY(-1px)",
          boxShadow: "0 1px 0 rgba(255,255,255,.18) inset, 0 14px 28px -8px color-mix(in srgb, var(--teal) 80%, transparent)",
        },
        "&:hover .MuiButton-endIcon": { transform: "translateX(3px)" },
        "&:active": { transform: "translateY(0)" },
        "&.Mui-disabled": { color: "#fff", opacity: 0.75, background: "linear-gradient(135deg, var(--teal), var(--teal-dark))" },
      }}
    >
      {pending ? "Signing in…" : "Sign in"}
    </Button>
  );
}

export default function SignInForm({ next }: { next: string }) {
  const [state, action] = useFormState<SignInState, FormData>(signInAction, {});
  const [show, setShow] = useState(false);
  return (
    <form action={action}>
      <Stack spacing={2.25}>
        {state.error && <Alert severity="error" sx={{ borderRadius: "12px" }}>{state.error}</Alert>}
        <input type="hidden" name="next" value={next} />
        <Field id="email" label="Email">
          <OutlinedInput
            id="email" name="email" type="email" autoComplete="username" required autoFocus fullWidth
            placeholder="name@realcognita.com"
            startAdornment={<InputAdornment position="start"><Icon d={ICONS.mail} /></InputAdornment>}
            sx={inputSx}
          />
        </Field>
        <Field id="password" label="Password">
          <OutlinedInput
            id="password" name="password" type={show ? "text" : "password"} autoComplete="current-password" required fullWidth
            placeholder="Enter your password"
            startAdornment={<InputAdornment position="start"><Icon d={ICONS.lock} /></InputAdornment>}
            endAdornment={
              <InputAdornment position="end">
                <IconButton
                  edge="end" size="small" onClick={() => setShow((s) => !s)} aria-pressed={show}
                  aria-label={show ? "Hide password" : "Show password"}
                  sx={{ color: "var(--muted)", "&:hover": { color: "var(--teal)" } }}
                >
                  <Icon d={show ? ICONS.eyeOff : ICONS.eye} />
                </IconButton>
              </InputAdornment>
            }
            sx={inputSx}
          />
        </Field>
        <Submit />
      </Stack>
    </form>
  );
}
