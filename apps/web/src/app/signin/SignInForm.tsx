"use client";

import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import { useFormState, useFormStatus } from "react-dom";
import { signInAction, type SignInState } from "./actions";

function Submit() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="contained" size="large" disabled={pending} sx={{ minHeight: 50, fontSize: 15 }}>
      {pending ? "Signing in…" : "Sign in"}
    </Button>
  );
}

export default function SignInForm({ next }: { next: string }) {
  const [state, action] = useFormState<SignInState, FormData>(signInAction, {});
  return (
    <form action={action}>
      <Stack spacing={2}>
        {state.error && <Alert severity="error">{state.error}</Alert>}
        <input type="hidden" name="next" value={next} />
        <TextField label="Email" name="email" type="email" autoComplete="username" required autoFocus fullWidth />
        <TextField label="Password" name="password" type="password" autoComplete="current-password" required fullWidth />
        <Submit />
      </Stack>
    </form>
  );
}
