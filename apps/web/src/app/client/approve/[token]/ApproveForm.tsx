"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import { useState } from "react";
import { Field } from "@/components/qualitygate/inputs";
import AppButton from "@/components/ui/AppButton";
import EmptyState from "@/components/ui/EmptyState";
import FactGrid from "@/components/ui/FactGrid";
import Icon from "@/components/ui/Icon";
import { cardSx } from "@/components/ui/SectionCard";
import { formatDate } from "@/lib/qgFormat";
import type { ClientView } from "@/lib/qgTypes";

const DISCLAIMER = "Approval authorises Realcognita to begin drafting. It is not a technical compliance certification.";

/** The client's change list with Approve / Request changes. Posts to the public approval route. */
export default function ApproveForm({ token, view }: { token: string; view: ClientView }) {
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState<"approve" | "changes" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<"approved" | "changes_requested" | null>(null);

  const decide = async (approved: boolean) => {
    if (!approved && comment.trim().length < 3) {
      setError("Tell us what should change before sending the list back.");
      return;
    }
    setError(null);
    setBusy(approved ? "approve" : "changes");
    try {
      const res = await fetch(`/api/client/approve/${token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ approved, comment: comment.trim() }),
      });
      const body = (await res.json().catch(() => ({}))) as { state?: "approved" | "changes_requested"; error?: string };
      if (!res.ok) {
        setError(body.error ?? "Your decision could not be recorded. Try again.");
        return;
      }
      setDone(body.state ?? (approved ? "approved" : "changes_requested"));
    } catch {
      setError("Your decision could not be recorded. Check the connection and try again.");
    } finally {
      setBusy(null);
    }
  };

  if (done) {
    return (
      <Box sx={{ ...cardSx, maxWidth: 620, mx: "auto" }}>
        <EmptyState
          role="status"
          icon="checkCircle"
          title="Thank you — your decision is recorded"
          body={done === "approved"
            ? "Drafting can now begin on the approved changes. We will email you when the work is complete and checked."
            : "We have your comments. The project team will update the change list and send it to you again."}
        />
      </Box>
    );
  }

  return (
    <Box sx={{ display: "grid", gap: 3 }}>
      <Box>
        <Box sx={{ fontFamily: "var(--mono)", fontSize: 12.5, fontWeight: 600, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--link)" }}>
          {view.job_ref} · Round {view.round_no}
        </Box>
        <Box component="h1" sx={{ m: 0, mt: 1, fontSize: { xs: 26, sm: 32 }, fontWeight: 800, letterSpacing: "-.015em", lineHeight: 1.15, color: "var(--heading)", textWrap: "balance" }}>
          Please approve the requested changes
        </Box>
        <Box component="p" sx={{ m: 0, mt: 1.25, fontSize: 15.5, lineHeight: 1.55, color: "var(--muted)", maxWidth: "62ch" }}>
          Below is the list of changes we took from your marked-up drawings for <b>{view.job_name}</b>. Check that it matches what you asked
          for. We start drafting only after you approve.
        </Box>
      </Box>

      <Box sx={[cardSx, { p: { xs: 2.5, sm: 3 } }]}>
        <FactGrid
          min={150}
          items={[
            { label: "Client", value: view.client },
            { label: "Job", value: view.job_name },
            { label: "Region", value: view.region },
            { label: "Due date", value: view.due_date ? formatDate(view.due_date) : "Not set" },
            ...(view.expires_at ? [{ label: "Link valid until", value: formatDate(view.expires_at) }] : []),
          ]}
        />
      </Box>

      <Box component="section" aria-labelledby="changes-title" sx={[cardSx, { p: { xs: 2.5, sm: 3 }, display: "grid", gap: 2 }]}>
        <Box component="h2" id="changes-title" sx={{ m: 0, fontSize: 18, fontWeight: 800, color: "var(--heading)" }}>
          {view.tasks.length} requested change{view.tasks.length === 1 ? "" : "s"}
        </Box>
        <Box component="ol" sx={{ m: 0, p: 0, listStyle: "none", display: "grid", gap: 1.25 }}>
          {view.tasks.map((t) => (
            <Box component="li" key={t.seq} sx={{ display: "grid", gridTemplateColumns: "36px minmax(0, 1fr)", gap: 1.5, p: 1.75, borderRadius: "12px", bgcolor: "var(--subtle)", border: "1px solid var(--border)" }}>
              <Box aria-hidden sx={{ width: 32, height: 32, borderRadius: "10px", display: "grid", placeItems: "center", fontSize: 13, fontWeight: 800, color: "#fff", background: "linear-gradient(135deg, var(--teal), var(--teal-dark))" }}>
                {t.seq}
              </Box>
              <Box sx={{ minWidth: 0 }}>
                <Box sx={{ fontSize: 15, lineHeight: 1.5, fontWeight: 600, color: "var(--heading)", overflowWrap: "anywhere" }}>{t.description}</Box>
                <Box sx={{ mt: 0.5, fontSize: 12.5, color: "var(--muted)", overflowWrap: "anywhere" }}>Sheet {t.page} · {t.source_file}</Box>
              </Box>
            </Box>
          ))}
        </Box>
      </Box>

      <Box component="section" aria-label="Your decision" sx={[cardSx, { p: { xs: 2.5, sm: 3 }, display: "grid", gap: 2 }]}>
        <Field id="client-comment" label="Comments" value={comment} onChange={setComment} multiline minRows={3} maxLength={3000}
          hint="Optional when you approve. Needed if you ask for changes: tell us what is missing or wrong." />
        {error && <Alert severity="error" role="alert">{error}</Alert>}
        <Box sx={{ display: "flex", flexDirection: { xs: "column-reverse", sm: "row" }, gap: 1.25, justifyContent: "flex-end", "& > *": { width: { xs: "100%", sm: "auto" } } }}>
          <AppButton loading={busy === "changes"} disabled={!!busy} onClick={() => void decide(false)}>Request changes</AppButton>
          <AppButton variant="primary" loading={busy === "approve"} disabled={!!busy} onClick={() => void decide(true)}
            startIcon={<Icon name="checkCircle" size={18} />}>
            Approve changes
          </AppButton>
        </Box>
        <Box sx={{ display: "flex", gap: 1, alignItems: "flex-start", fontSize: 12.5, lineHeight: 1.5, color: "var(--muted)", pt: 1.5, borderTop: "1px solid var(--border)" }}>
          <Box sx={{ color: "var(--link)", mt: "1px" }}><Icon name="shield" size={15} /></Box>
          {DISCLAIMER}
        </Box>
      </Box>
    </Box>
  );
}
