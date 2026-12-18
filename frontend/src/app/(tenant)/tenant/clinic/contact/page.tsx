import { buildSeoMetadata } from "@/lib/seo";
import { redirect } from "next/navigation";

export const metadata = buildSeoMetadata({
  title: "Contact",
  description: "Learn about contact with Klinivate EMR.",
});

export default function Page() {
  redirect("/contact");
}

