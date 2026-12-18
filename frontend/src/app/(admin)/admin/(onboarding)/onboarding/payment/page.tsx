import { redirect } from "next/navigation";

/**
 * Payment is taken on the review step (/onboarding/overview) through
 * Razorpay. This old address only forwards there, keeping the onboarding
 * token, so a bookmarked link still lands on the real checkout.
 */
export default async function PaymentPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const token = params.onboardingToken;
  const query = typeof token === "string" && token ? `?${new URLSearchParams({ onboardingToken: token })}` : "";
  redirect(`/onboarding/overview${query}`);
}
