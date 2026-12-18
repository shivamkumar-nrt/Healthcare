import { buildSeoMetadata } from "@/lib/seo";
import Login from "@/components/admin/pages/auth/Login";

export const metadata = buildSeoMetadata({
  title: "Login",
  description: "Securely access login.",
  isProtected: true,
});

export default function LoginPage() {
  return <Login />;
}

