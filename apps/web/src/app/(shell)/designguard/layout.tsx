import type { ReactNode } from "react";
import SectionTabs from "@/components/designguard/SectionTabs";
import { getSession } from "@/lib/auth/session";
import { can } from "@/lib/permissions";

/** Section tabs above every DesignGuard page, only for people who may open DesignGuard. */
export default async function DesignGuardLayout({ children }: { children: ReactNode }) {
  const s = await getSession();
  return (
    <>
      {can(s, "designguard.view") && <SectionTabs />}
      {children}
    </>
  );
}
