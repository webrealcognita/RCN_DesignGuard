import Box from "@mui/material/Box";
import PageHeader from "@/components/PageHeader";
import ProfileCard from "@/components/profile/ProfileCard";
import { requireSession } from "@/lib/auth/session";
import { PERMISSIONS, type Permission } from "@/lib/permissions";

export const metadata = { title: "Your profile · RDMS Modules" };
export const dynamic = "force-dynamic";

export default async function ProfilePage() {
  const s = await requireSession("/profile");
  const labels = s.permissions.filter((p): p is Permission => p in PERMISSIONS).map((p) => PERMISSIONS[p]);
  return (
    <Box sx={{ minWidth: 0 }}>
      <PageHeader eyebrow="Account" title="Your profile" subtitle="Your name and what you can do in RDMS Modules." />
      <ProfileCard name={s.name} email={s.email} roleName={s.roleName} permissions={labels} />
    </Box>
  );
}
