"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import { useEffect, useState } from "react";
import AppButton from "@/components/ui/AppButton";
import EmptyState from "@/components/ui/EmptyState";
import Icon from "@/components/ui/Icon";
import { aiInstruction, showPlan } from "@/lib/qgAi";
import { ago, elapsed } from "@/lib/qgFormat";
import type { QgTask } from "@/lib/qgTypes";
import ActionDialog from "./ActionDialog";
import AiSuggestions from "./AiSuggestions";
import AiTaskPlan from "./AiTaskPlan";
import Chip from "./Chip";
import { Field } from "./inputs";
import ProgressBar from "./ProgressBar";
import { has, type PanelProps } from "./types";

type Dialog =
  | { kind: "add" }
  | { kind: "edit"; task: QgTask }
  | { kind: "remove"; task: QgTask }
  | { kind: "done"; task: QgTask }
  | null;

/** The change register: one row per client redline. Intake edits it before approval; drafters time and tick it. */
export default function ChangeRegister({ round, perms, userId, userName, act }: PanelProps) {
  const editable = round.status === "INTAKE_REVIEW" && has(perms, "qg.intake");
  const drafting = round.status === "IN_PROGRESS" && has(perms, "qg.draft");
  const [dialog, setDialog] = useState<Dialog>(null);
  const [page, setPage] = useState("1");
  const [text, setText] = useState("");
  const [source, setSource] = useState("");
  const [note, setNote] = useState("");
  const [rewrite, setRewrite] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const mine = round.time_entries.find((e) => !e.stopped_at && e.user_id === userId);
  useEffect(() => {
    if (!mine) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [mine]);

  const open = (d: Dialog) => {
    act.setError(null);
    if (d?.kind === "edit") {
      setPage(String(d.task.page));
      setText(d.task.description);
    } else if (d?.kind === "add") {
      setPage("1");
      setText("");
      setSource("");
    } else if (d?.kind === "done") {
      setNote("");
      setRewrite(false);
    }
    setDialog(d);
  };
  const close = () => setDialog(null);
  const done = round.tasks.filter((t) => t.done).length;
  const instruction = dialog?.kind === "done" ? aiInstruction(round, dialog.task.id) : undefined;
  const pageNo = Number(page);
  const pageOk = Number.isInteger(pageNo) && pageNo >= 1 && pageNo <= 1000;

  const confirm = async () => {
    if (!dialog) return;
    let ok: unknown = null;
    if (dialog.kind === "add") {
      ok = await act.run("tasks", { page: pageNo, description: text.trim(), ...(source.trim() ? { source_file: source.trim() } : {}) });
    } else if (dialog.kind === "edit") {
      ok = await act.run(`tasks/${dialog.task.id}`, { page: pageNo, description: text.trim() }, "PATCH");
    } else if (dialog.kind === "remove") {
      ok = await act.run(`tasks/${dialog.task.id}`, undefined, "DELETE");
    } else {
      const rated = instruction ? { ai_rewrite: rewrite } : {};
      ok = await act.run(`tasks/${dialog.task.id}`, { done: true, note: note.trim(), ...rated }, "PATCH");
    }
    if (ok) close();
  };

  return (
    <Box sx={{ display: "grid", gap: 2.5 }}>
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 2 }}>
        <Box sx={{ flex: "1 1 240px", display: "grid", gap: 0.75, minWidth: 0 }}>
          <Box sx={{ fontSize: 13.5, fontWeight: 700, color: "var(--heading)" }}>
            {round.tasks.length === 0 ? "No changes in the register yet" : `${done} of ${round.tasks.length} changes done`}
          </Box>
          {round.tasks.length > 0 && <ProgressBar done={done} total={round.tasks.length} />}
        </Box>
        {editable && (
          <AppButton size="small" onClick={() => open({ kind: "add" })} startIcon={<Icon name="file" size={16} />}>Add change</AppButton>
        )}
      </Box>

      <AiSuggestions round={round} perms={perms} userId={userId} userName={userName} act={act} />

      {act.error && !dialog && act.errorPath?.startsWith("tasks") && <Alert severity="error" role="alert">{act.error}</Alert>}
      {round.tasks.length === 0 ? (
        <EmptyState
          icon="layers"
          title={round.scanned_at ? "The scan found no redlines" : "Scan the markups to build the register"}
          body={round.scanned_at
            ? "Add each change the client asked for by hand, with the sheet it is on."
            : "The scan reads PDF comments and REDLINE / CHANGE REQUEST notes into numbered changes."}
        />
      ) : (
        <Box component="ol" aria-label="Change register" sx={{ m: 0, p: 0, listStyle: "none", display: "grid", gap: 1.25 }}>
          {round.tasks.map((t) => {
            const running = round.time_entries.find((e) => !e.stopped_at && e.task_id === t.id);
            const myTimer = running && running.user_id === userId ? running : undefined;
            return (
              <Box
                component="li"
                key={t.id}
                sx={{
                  display: "grid", gap: 1.5, p: { xs: 1.75, sm: 2 }, borderRadius: "12px", minWidth: 0,
                  gridTemplateColumns: { xs: "auto minmax(0, 1fr)", md: "auto minmax(0, 1fr) auto" },
                  bgcolor: t.done ? "color-mix(in srgb, var(--pass) 4%, var(--surface))" : "var(--surface)",
                  border: "1px solid", borderColor: myTimer ? "var(--teal)" : "var(--border)",
                  boxShadow: myTimer ? "0 0 0 3px color-mix(in srgb, var(--teal) 14%, transparent)" : "none",
                }}
              >
                <Box
                  aria-hidden
                  sx={{
                    width: 32, height: 32, borderRadius: "10px", display: "grid", placeItems: "center", fontSize: 13, fontWeight: 800,
                    color: t.done ? "#fff" : "var(--heading)", bgcolor: t.done ? "var(--pass)" : "var(--chip)", fontVariantNumeric: "tabular-nums",
                  }}
                >
                  {t.done ? <Icon name="check" size={16} strokeWidth={2.6} /> : t.seq}
                </Box>
                <Box sx={{ minWidth: 0, display: "grid", gap: 0.75 }}>
                  <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 0.75 }}>
                    <Box component="span" sx={{ fontSize: 12, fontWeight: 800, color: "var(--muted)" }}>#{t.seq}</Box>
                    <Chip color="var(--link)">Sheet {t.page}</Chip>
                    <Chip color={t.source === "ai" ? "var(--teal)" : undefined}>{t.source === "scan" ? "From scan" : t.source === "ai" ? "From AI" : "Added by hand"}</Chip>
                    {running && <Chip color="var(--teal)">Timer running{myTimer ? "" : ` · ${running.user_name}`}</Chip>}
                  </Box>
                  <Box sx={{ fontSize: 14.5, lineHeight: 1.5, fontWeight: 600, color: "var(--heading)", overflowWrap: "anywhere" }}>{t.description}</Box>
                  <Box sx={{ fontSize: 12.5, color: "var(--muted)", overflowWrap: "anywhere" }}>
                    {t.source_file}
                    {t.evidence && t.evidence !== t.description ? <> · <Box component="span" sx={{ fontStyle: "italic" }}>“{t.evidence}”</Box></> : null}
                  </Box>
                  {t.done && (
                    <Box sx={{ fontSize: 12.5, color: "var(--pass)", fontWeight: 600, overflowWrap: "anywhere" }}>
                      Done{t.done_by ? ` by ${t.done_by}` : ""} · <span suppressHydrationWarning>{ago(t.done_at)}</span>{t.done_note ? ` — ${t.done_note}` : ""}
                      {t.ai_rewrite && <Box component="span" sx={{ color: "var(--muted)", fontWeight: 500 }}> · the AI instruction needed rewriting</Box>}
                    </Box>
                  )}
                </Box>
                {(editable || drafting) && (
                  <Box sx={{ gridColumn: { xs: "1 / -1", md: "auto" }, display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: { xs: "flex-start", md: "flex-end" }, gap: 1 }}>
                    {editable && (
                      <>
                        <AppButton size="small" onClick={() => open({ kind: "edit", task: t })}>Edit</AppButton>
                        <AppButton size="small" onClick={() => open({ kind: "remove", task: t })} startIcon={<Icon name="trash" size={15} />}>Remove</AppButton>
                      </>
                    )}
                    {drafting && !t.done && (
                      <>
                        {myTimer ? (
                          <AppButton size="small" loading={act.busy === `tasks/${t.id}/clock/stop`} onClick={() => act.run(`tasks/${t.id}/clock/stop`)}
                            sx={{ fontVariantNumeric: "tabular-nums" }} startIcon={<Icon name="x" size={15} />}>
                            Stop <span suppressHydrationWarning>{elapsed(myTimer.started_at, now)}</span>
                          </AppButton>
                        ) : (
                          <AppButton size="small" disabled={!!running} loading={act.busy === `tasks/${t.id}/clock/start`}
                            onClick={() => act.run(`tasks/${t.id}/clock/start`)} startIcon={<Icon name="play" size={14} />}>
                            Start timer
                          </AppButton>
                        )}
                        <AppButton size="small" variant="primary" disabled={!!running} onClick={() => open({ kind: "done", task: t })}
                          startIcon={<Icon name="check" size={15} strokeWidth={2.4} />}>
                          Mark done
                        </AppButton>
                      </>
                    )}
                    {drafting && t.done && (
                      <AppButton size="small" loading={act.busy === `tasks/${t.id}`} onClick={() => act.run(`tasks/${t.id}`, { done: false, note: "" }, "PATCH")}>
                        Reopen
                      </AppButton>
                    )}
                  </Box>
                )}
              </Box>
            );
          })}
        </Box>
      )}

      {showPlan(round) && <AiTaskPlan round={round} perms={perms} userId={userId} userName={userName} act={act} />}

      <ActionDialog
        open={dialog?.kind === "add" || dialog?.kind === "edit"}
        title={dialog?.kind === "edit" ? `Edit change #${dialog.task.seq}` : "Add a change"}
        body="Write the change as the client asked for it, and the sheet it is on. The client approves this wording."
        confirmLabel={dialog?.kind === "edit" ? "Save change" : "Add change"}
        icon="file"
        busy={!!act.busy}
        error={act.error}
        canConfirm={pageOk && text.trim().length >= 3}
        onClose={close}
        onConfirm={() => void confirm()}
      >
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "minmax(0, 1fr)", sm: "120px minmax(0, 1fr)" } }}>
          <Field id="qg-task-page" label="Sheet" value={page} onChange={setPage} maxLength={4} required />
          {dialog?.kind === "add" && <Field id="qg-task-source" label="Source" value={source} onChange={setSource} maxLength={250} placeholder="Client instruction" />}
        </Box>
        <Field id="qg-task-text" label="Requested change" value={text} onChange={setText} multiline minRows={3} maxLength={2000} required />
      </ActionDialog>

      <ActionDialog
        open={dialog?.kind === "remove"}
        title={dialog?.kind === "remove" ? `Remove change #${dialog.task.seq}?` : ""}
        body="It leaves the register and will not be sent to the client. The removal is recorded."
        confirmLabel="Remove change"
        danger
        busy={!!act.busy}
        error={act.error}
        onClose={close}
        onConfirm={() => void confirm()}
      />

      <ActionDialog
        open={dialog?.kind === "done"}
        title={dialog?.kind === "done" ? `Mark change #${dialog.task.seq} done` : ""}
        body={dialog?.kind === "done" ? dialog.task.description : ""}
        confirmLabel="Mark done"
        icon="checkCircle"
        busy={!!act.busy}
        error={act.error}
        userName={userName}
        canConfirm={note.trim().length >= 3}
        onClose={close}
        onConfirm={() => void confirm()}
      >
        <Field id="qg-done-note" label="Completion note" value={note} onChange={setNote} multiline minRows={3} maxLength={2000} required
          hint="What changed and where, so the Team Leader and QA/QC can check it (for example: Garage widened to 6.0 m on A-101 and A-201)." />
        {instruction && (
          <Box sx={{ display: "grid", gap: 0.5 }}>
            <Box sx={{ fontSize: 12.5, color: "var(--muted)", overflowWrap: "anywhere" }}>AI instruction: {instruction.action}</Box>
            <FormControlLabel
              control={<Checkbox checked={rewrite} disabled={!!act.busy} onChange={(e) => setRewrite(e.target.checked)} />}
              label="The AI instruction needed rewriting"
              sx={{ m: 0, "& .MuiFormControlLabel-label": { fontSize: 14, color: "var(--text)" } }}
            />
          </Box>
        )}
      </ActionDialog>
    </Box>
  );
}
