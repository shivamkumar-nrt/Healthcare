import { buildSeoMetadata } from "@/lib/seo";
import ForgotPassword from "@/components/admin/pages/auth/ForgotPassword";

export const metadata = buildSeoMetadata({
  title: "Forgot Password",
  description: "Securely access forgot password.",
  isProtected: true,
});

export default function ForgotPasswordPage() {
  return <ForgotPassword />;
}

