import { buildSeoMetadata } from "@/lib/seo";
import { redirect } from "next/navigation";

export const metadata = buildSeoMetadata({
  title: "Doctor Details",
  description: "Learn about doctor details with Klinivate EMR.",
});

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect(`/doctors/${id}`);
}

