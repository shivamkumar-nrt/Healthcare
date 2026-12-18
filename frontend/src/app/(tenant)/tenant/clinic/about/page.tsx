import { buildSeoMetadata } from "@/lib/seo";
import { redirect } from "next/navigation";

export const metadata = buildSeoMetadata({
  title: "About",
  description: "Learn about about with Klinivate EMR.",
});

export default function Page() {
  redirect("/about");
}

