/**
 * The password rules a clinic enforces — the same check the server runs
 * (backend/src/common/security/password-policy.util.ts), with the same
 * messages, so the form refuses exactly what the server would.
 */
export interface PasswordPolicy {
  minPasswordLength: number;
  requireUppercase: boolean;
  requireLowercase: boolean;
  requireNumbers: boolean;
  requireSpecialChars: boolean;
  allowedSpecialChars: string;
}

/** The policy a new clinic starts with; clinic signup is held to it. */
export const DEFAULT_TENANT_PASSWORD_POLICY: Readonly<PasswordPolicy> = Object.freeze({
  minPasswordLength: 8,
  requireUppercase: true,
  requireLowercase: true,
  requireNumbers: true,
  requireSpecialChars: true,
  allowedSpecialChars: "!@#$%^&*()_+-=[]{}|;:,.<>?",
});

/** The first rule the password breaks, as a message for the person, or null. */
export function findPasswordPolicyViolation(
  password: string,
  policy: PasswordPolicy,
): string | null {
  if (password.length < policy.minPasswordLength) {
    return `Password must be at least ${policy.minPasswordLength} characters long.`;
  }
  if (policy.requireUppercase && !/[A-Z]/.test(password)) {
    return "Password must include at least one uppercase letter.";
  }
  if (policy.requireLowercase && !/[a-z]/.test(password)) {
    return "Password must include at least one lowercase letter.";
  }
  if (policy.requireNumbers && !/[0-9]/.test(password)) {
    return "Password must include at least one number.";
  }
  if (policy.requireSpecialChars) {
    const allowedChars = policy.allowedSpecialChars || "";
    if (!allowedChars) {
      return "Allowed special character set is empty in tenant security settings.";
    }
    if (![...password].some((char) => allowedChars.includes(char))) {
      return `Password must include at least one special character (${allowedChars}).`;
    }
    if ([...password].some((char) => /[^a-zA-Z0-9]/.test(char) && !allowedChars.includes(char))) {
      return `Password may only use these special characters: ${allowedChars}`;
    }
  }
  return null;
}

/** A one-line summary of the rules, for the hint under a password field. */
export function describePasswordPolicy(policy: PasswordPolicy): string {
  const parts = [`at least ${policy.minPasswordLength} characters`];
  if (policy.requireUppercase) parts.push("an uppercase letter");
  if (policy.requireLowercase) parts.push("a lowercase letter");
  if (policy.requireNumbers) parts.push("a number");
  if (policy.requireSpecialChars) parts.push("a special character");
  return `Use ${parts.join(", ")}.`;
}
