import { buildSeoMetadata } from "@/lib/seo";
import { redirect } from "next/navigation";

export const metadata = buildSeoMetadata({
  title: "Services",
  description: "Learn about services with Klinivate EMR.",
});

export default function Page() {
  redirect("/services");
}

