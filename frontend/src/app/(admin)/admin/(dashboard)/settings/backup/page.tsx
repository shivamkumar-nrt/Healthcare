import { buildSeoMetadata } from "@/lib/seo";
import { BackupRestoreSettings } from "@/components/admin/pages/settings/BackupRestoreSettings";

export const metadata = buildSeoMetadata({
  title: "Backup",
  description: "Manage backup in the Settings area of the admin console.",
  isProtected: true,
});

export default function Page() {
  return <BackupRestoreSettings />;
}

