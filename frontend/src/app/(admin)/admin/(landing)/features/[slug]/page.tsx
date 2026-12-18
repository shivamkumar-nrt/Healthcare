import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { buildSeoMetadata } from "@/lib/seo";
import { FeatureDetail } from "@/components/admin/landing/MarketingPages";
import { MODULES, findModule } from "@/components/admin/landing/marketing-content";

type Params = Promise<{ slug: string }>;

export const dynamicParams = false;

export function generateStaticParams() {
  return MODULES.map((item) => ({ slug: item.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Params;
}): Promise<Metadata> {
  const feature = findModule((await params).slug);
  if (!feature) return buildSeoMetadata({ title: "Feature not found" });
  return buildSeoMetadata({
    title: feature.seoTitle,
    description: feature.overview.slice(0, 160),
  });
}

export default async function FeaturePage({ params }: { params: Params }) {
  const { slug } = await params;
  if (!findModule(slug)) notFound();
  return <FeatureDetail slug={slug} />;
}
