import Box from "@mui/material/Box";
import EmptyState from "@/components/ui/EmptyState";
import { cardSx } from "@/components/ui/SectionCard";
import { EngineError } from "@/lib/designguard";
import { CLIENT_TOKEN_RE, qgCall } from "@/lib/qg";
import type { ClientView } from "@/lib/qgTypes";
import ApproveForm from "./ApproveForm";

export const metadata = { title: "Approve changes · Realcognita" };
export const dynamic = "force-dynamic";

const CONTACT = "Contact your Realcognita project lead if you need a new link.";

const STATES = {
  invalid: { icon: "xCircle", title: "This approval link is not valid", body: `Check that the whole link was copied from the email. ${CONTACT}` },
  expired: { icon: "info", title: "This approval link has expired", body: `Links work for 14 days. ${CONTACT}` },
  decided: { icon: "checkCircle", title: "A decision is already recorded", body: "This change list has already been approved or sent back. Thank you — there is nothing more to do here." },
  down: { icon: "alert", title: "The approval service is not available right now", body: "Please try the link again in a few minutes." },
} as const;

function Message({ state }: { state: keyof typeof STATES }) {
  const m = STATES[state];
  return (
    <Box sx={{ ...cardSx, maxWidth: 620, mx: "auto" }}>
      <EmptyState role="status" icon={m.icon} title={m.title} body={m.body} />
    </Box>
  );
}

async function load(token: string): Promise<ClientView | keyof typeof STATES> {
  if (!CLIENT_TOKEN_RE.test(token)) return "invalid";
  try {
    const res = await qgCall(`/api/client/rounds/${token}`, null);
    if (res.status === 404) return "invalid";
    if (res.status === 410) return "expired";
    if (res.status === 409) return "decided";
    if (!res.ok) return "down";
    return (await res.json()) as ClientView;
  } catch (e) {
    if (e instanceof EngineError) return "down";
    throw e;
  }
}

export default async function ClientApprovePage({ params }: { params: { token: string } }) {
  const view = await load(params.token);
  if (typeof view === "string") return <Message state={view} />;
  return <ApproveForm token={params.token} view={view} />;
}
