import { buildSeoMetadata } from "@/lib/seo";
import { Suspense } from "react";
import { UsersPage } from "@/components/admin/pages/users/UsersPage";

export const metadata = buildSeoMetadata({
  title: "Users",
  description: "Manage users in the Users area of the admin console.",
  isProtected: true,
});

export default function Page() {
  return (
    <Suspense fallback={<div>Loading...</div>}>
      <UsersPage />
    </Suspense>
  );
}

