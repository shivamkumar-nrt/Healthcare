'use client';

import JSEncrypt from 'jsencrypt';
import { apiPost } from './http';

/**
 * Sign-in against the Klinivate tenant auth API.
 *
 * Credentials are RSA-encrypted in the browser before they leave it, which is
 * what the backend expects: it decrypts with its own private key. The session
 * token never reaches this code - the proxy strips it out of the response and
 * stores it in an httpOnly cookie.
 */

export type LoginChallengeType =
  | 'LOGIN_SUCCESS'
  | 'EMAIL_OTP_CHALLENGE'
  | 'SMS_OTP_CHALLENGE'
  | 'AUTH_APP_CHALLENGE'
  | 'AUTH_APP_ENROLL_REQUIRED'
  | 'PASSWORD_CHANGE_REQUIRED'
  | 'ONBOARDING_REQUIRED'
  | string;

export interface LoginResponse {
  challengeType: LoginChallengeType;
  challengeToken?: string;
  userId?: string;
  userType?: string;
  tenantSlug?: string;
  message?: string;
  access_token?: string;
  user?: { id: string; email: string; userType?: string };
}

function encryptCredentials(payload: Record<string, unknown>): string {
  const publicKey = process.env.NEXT_PUBLIC_RSA_PUBLIC_KEY;
  if (!publicKey) {
    throw new Error(
      'Login is not configured: NEXT_PUBLIC_RSA_PUBLIC_KEY is missing from the environment.',
    );
  }

  const encryptor = new JSEncrypt();
  encryptor.setPublicKey(publicKey);
  const encrypted = encryptor.encrypt(JSON.stringify(payload));
  if (!encrypted) {
    throw new Error('Could not secure your credentials. Refresh the page and try again.');
  }
  return encrypted;
}

export const authService = {
  login(email: string, password: string): Promise<LoginResponse> {
    return apiPost<LoginResponse>('/auth/login', {
      data: encryptCredentials({ email, password, rememberDevice: false }),
    });
  },

  verifyOtp(userId: string, code: string): Promise<LoginResponse> {
    return apiPost<LoginResponse>('/auth/verify-otp', { userId, code });
  },

  /** `channel` in the reply is where the code really went (SMS can fall back to email). */
  resendOtp(
    userId: string,
    channel: 'email' | 'sms' = 'email',
  ): Promise<{ channel: 'email' | 'sms'; message: string }> {
    return apiPost<{ channel: 'email' | 'sms'; message: string }>('/auth/resend-otp', {
      userId,
      channel,
    });
  },

  verifyAuthenticator(challengeToken: string, code: string): Promise<LoginResponse> {
    return apiPost<LoginResponse>('/auth/verify-authenticator', { challengeToken, code });
  },
};
