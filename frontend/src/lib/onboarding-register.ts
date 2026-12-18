export type OnboardingRegisterField = "slug" | "email" | "phone" | "password" | "facilityName";

/**
 * Which signup field a server refusal is about, so the message can sit under
 * that field rather than only in a toast. Null when it is about none of them.
 */
export function fieldForRegisterError(message: string): OnboardingRegisterField | null {
  const text = message.toLowerCase();
  if (text.startsWith("password")) return "password";
  if (text.includes("slug") && !text.includes("email")) return "slug";
  if (text.startsWith("email already exists") || text.startsWith("email must")) return "email";
  if (text.startsWith("phone")) return "phone";
  if (text.startsWith("facilityname") || text.startsWith("facility name")) return "facilityName";
  return null;
}
