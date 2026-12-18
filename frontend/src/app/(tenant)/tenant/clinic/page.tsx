import { buildSeoMetadata } from "@/lib/seo";
import { redirect } from "next/navigation";

export const metadata = buildSeoMetadata({
  title: "Clinic Home",
  description: "Explore clinic services, doctors, appointments, and patient care information powered by Klinivate EMR.",
});

export default function Page() {
  redirect("/");
}

