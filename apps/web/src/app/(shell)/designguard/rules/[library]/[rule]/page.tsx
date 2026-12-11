import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/PageHeader";
import RuleDetail from "@/components/designguard/RuleDetail";
import BackLink from "@/components/designguard/guides/BackLink";
import { requireSession } from "@/lib/auth/session";
import { EngineError, engineJson } from "@/lib/designguard";
import type { DgRuleDetail, DgMeta, DgSource } from "@/lib/dgTypes";
import { actingUser } from "@/lib/engine";
import { can } from "@/lib/permissions";

export const metadata = { title: "DesignGuard rule · RDMS Modules" };
export const dynamic = "force-dynamic";

export default async function RulePage({ params }: { params: { library: string; rule: string } }) {
  const s = await requireSession(`/designguard/rules/${params.library}/${params.rule}`);
  if (!can(s, "designguard.library.view")) return <NoAccess permission="designguard.library.view" />;

  let detail: DgRuleDetail | null = null;
  let sources: DgSource[] = [];
  let meta: DgMeta | null = null;
  let error: string | null = null;
  try {
    const user = actingUser(s);
    [detail, sources, meta] = await Promise.all([
      engineJson<DgRuleDetail>(`/api/rules/${encodeURIComponent(params.library)}/${encodeURIComponent(params.rule)}`, user),
      engineJson<DgSource[]>("/api/sources", user),
      engineJson<DgMeta>("/api/meta", user),
    ]);
  } catch (e) {
    console.error("DesignGuard rule load failed", e);
    error = e instanceof EngineError && e.status === 404
      ? "This rule was not found."
      : "Could not load this rule. DesignGuard may be unreachable. Refresh in a minute.";
  }
  const d = new Date();
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return (
    <Box sx={{ minWidth: 0 }}>
      <BackLink href="/designguard/rules">Rule library</BackLink>
      <PageHeader title="Rule review" subtitle="Propose a change, send it for validation and see who approved what." />
      {detail && meta ? (
        <RuleDetail
          detail={detail}
          sources={sources}
          meta={meta}
          canEdit={can(s, "designguard.rules.edit")}
          canValidate={can(s, "designguard.rules.validate")}
          userId={s.userId}
          userName={s.name}
          today={today}
        />
      ) : (
        <Alert severity="error">{error}</Alert>
      )}
    </Box>
  );
}
