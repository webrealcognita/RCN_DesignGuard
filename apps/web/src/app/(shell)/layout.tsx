import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import AppShell from "@/components/shell/AppShell";
import { getSession } from "@/lib/auth/session";
import { navFor, RAIL_SCRIPT } from "@/lib/nav";
import { can } from "@/lib/permissions";

export default async function ShellLayout({ children }: { children: ReactNode }) {
  const s = await getSession();
  if (!s) redirect("/signin");
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: RAIL_SCRIPT }} />
      <AppShell nav={navFor(s.permissions)} user={{ name: s.name, roleName: s.roleName }} activity={can(s, "audit.view")}>
        {children}
      </AppShell>
    </>
  );
}
