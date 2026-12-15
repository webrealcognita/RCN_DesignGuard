"use client";

import Alert from "@mui/material/Alert";
import { useRouter } from "next/navigation";
import { useState } from "react";
import AppButton from "@/components/ui/AppButton";
import Icon from "@/components/ui/Icon";

/** Collect from the modules now; the page reloads a few seconds later with the fresh figures. */
export default function SyncButton({ syncing }: { syncing: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(syncing);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/intelligence/sync", { method: "POST" });
      if (!res.ok) {
        setError(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "That did not work. Try again.");
        setBusy(false);
        return;
      }
    } catch {
      setError("The AI Intelligence Engine could not be reached. Try again.");
      setBusy(false);
      return;
    }
    setTimeout(() => { setBusy(false); router.refresh(); }, 4000);
  }

  return (
    <>
      <AppButton onClick={run} disabled={busy} startIcon={<Icon name="layers" size={18} />}>
        {busy ? "Collecting…" : "Refresh from modules"}
      </AppButton>
      {error && <Alert severity="error" sx={{ mt: 1 }}>{error}</Alert>}
    </>
  );
}
