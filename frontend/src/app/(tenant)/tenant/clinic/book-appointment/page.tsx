import { buildSeoMetadata } from "@/lib/seo";
import { redirect } from "next/navigation";

export const metadata = buildSeoMetadata({
  title: "Book Appointment",
  description: "Learn about book appointment with Klinivate EMR.",
});

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ doctor?: string }>;
}) {
  const { doctor } = await searchParams;
  redirect(
    doctor
      ? `/book-appointment?doctor=${encodeURIComponent(doctor)}`
      : "/book-appointment",
  );
}

