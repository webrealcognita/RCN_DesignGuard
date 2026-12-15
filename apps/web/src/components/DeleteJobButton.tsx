"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmDialog } from "@/components/designguard/guides/shared";
import AppButton from "@/components/ui/AppButton";
import Icon from "@/components/ui/Icon";

/** "Delete job" with a confirm step naming what goes; on success returns to the jobs list. */
export default function DeleteJobButton({ jobRef, title, userName }: { jobRef: string; title: string; userName: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/jobs/${encodeURIComponent(jobRef)}`, { method: "DELETE" });
      if (res.ok) {
        router.push("/jobs");
        router.refresh();
        return;
      }
      const json = await res.json().catch(() => ({}));
      setError(typeof json?.error === "string" ? json.error : `The request failed (${res.status}).`);
    } catch {
      setError("Could not reach the platform. Check your connection and try again.");
    }
    setBusy(false);
  };

  return (
    <>
      <AppButton variant="dangerSoft" onClick={() => { setError(null); setOpen(true); }} startIcon={<Icon name="trash" size={16} />}>
        Delete job
      </AppButton>
      <ConfirmDialog
        open={open}
        danger
        title="Delete this job?"
        body={
          <>
            <b>{jobRef}</b> ({title}), its drawings, measurements, DesignGuard results and tracked actions are removed. This
            can&apos;t be undone. The activity log keeps a record of the deletion.
          </>
        }
        confirmLabel="Delete job"
        userName={userName}
        busy={busy}
        error={error}
        onClose={() => setOpen(false)}
        onConfirm={() => void remove()}
      />
    </>
  );
}
