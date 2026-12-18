/**
 * Handing a newly onboarded clinic owner from the signup success page to the
 * sign-in page on their own subdomain.
 *
 * Signup never signs anyone in: the onboarding token only drives the wizard,
 * and the session cookie is set by the login endpoint on the clinic's own
 * host. So "Go to Dashboard" lands on that host's login page — prefilled with
 * the owner's email and a welcome note, so it reads as the next step rather
 * than as having been logged out (QA 12-Oct row 36).
 *
 * Both values ride in the URL fragment, never the query string: a fragment is
 * not sent to the server, so the email does not reach access logs or a
 * Referer header. The login page clears it as soon as it has read it.
 */

const ONBOARDED_FLAG = "onboarded";
const EMAIL_KEY = "email";

export function buildOnboardedLoginHash(email?: string | null): string {
  const params = new URLSearchParams({ [ONBOARDED_FLAG]: "1" });
  const normalizedEmail = email?.trim().toLowerCase();
  if (normalizedEmail) {
    params.set(EMAIL_KEY, normalizedEmail);
  }
  return `#${params.toString()}`;
}

export type OnboardedLoginHandoff = {
  onboarded: boolean;
  email: string | null;
};

export function parseOnboardedLoginHash(
  hash: string | null | undefined,
): OnboardedLoginHandoff | null {
  if (!hash) return null;
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  if (params.get(ONBOARDED_FLAG) !== "1") return null;

  const email = params.get(EMAIL_KEY)?.trim().toLowerCase() || null;
  // Only something shaped like an email is put into the field.
  const looksLikeEmail = email !== null && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  return { onboarded: true, email: looksLikeEmail ? email : null };
}
