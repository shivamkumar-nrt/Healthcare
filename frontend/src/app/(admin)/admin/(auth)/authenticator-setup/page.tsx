import { buildSeoMetadata } from "@/lib/seo";
import { Suspense } from "react";
import { Loader2 } from "lucide-react";
import AuthenticatorSetup from "@/components/admin/pages/auth/AuthenticatorSetup";

export const metadata = buildSeoMetadata({
  title: "Authenticator Setup",
  description: "Securely access authenticator setup.",
  isProtected: true,
});

export default function Page() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen w-full flex bg-white dark:bg-black">
          <div className="hidden lg:flex lg:w-1/2 xl:w-3/5 bg-primary" />
          <div className="flex-1 flex items-center justify-center bg-white dark:bg-black">
            <Loader2 className="w-8 h-8 animate-spin text-primary" />
          </div>
        </div>
      }
    >
      <AuthenticatorSetup />
    </Suspense>
  );
}

