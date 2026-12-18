import { buildSeoMetadata } from "@/lib/seo";

export const metadata = buildSeoMetadata({
  title: "Public Access",
  description: "Learn about public access with Klinivate EMR.",
});

export default function LandingPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-between p-24">
      <h1 className="text-4xl font-bold">Klinivate EMR</h1>
      <p>Public Landing Page</p>
    </div>
  );
}

