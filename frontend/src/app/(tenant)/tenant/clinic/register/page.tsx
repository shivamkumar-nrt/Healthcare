import { buildSeoMetadata } from "@/lib/seo";
import { redirect } from "next/navigation";

export const metadata = buildSeoMetadata({
  title: "Register",
  description: "Learn about register with Klinivate EMR.",
});

export default function RoutePage() {
  redirect("/book-appointment");
}

