import { buildSeoMetadata } from "@/lib/seo";
import { redirect } from "next/navigation";

export const metadata = buildSeoMetadata({
  title: "Doctors",
  description: "Learn about doctors with Klinivate EMR.",
});

export default function Page() {
  redirect("/doctors");
}

