"use client";

import { ApiEndpoints } from "@/config/api";
import { clientApi } from "@/lib/client-api";

export interface PatientAuthSessionPatient {
  id: string;
  patientNumber: string;
  fullName: string;
  email: string | null;
  phone?: string | null;
  gender?: string | null;
  dateOfBirth?: string | null;
}

export interface PatientAuthChallengeResponse {
  challengeType: string;
  patientId?: string;
  /** Where a mobile code was sent, e.g. "+91 ******3210". */
  maskedPhone?: string;
  deliveredVia?: "sms" | "whatsapp" | "default_code" | "email" | "dev_log";
  access_token?: string;
  message?: string;
  patient?: PatientAuthSessionPatient;
}

export interface PatientPasswordLoginInput {
  /** Mobile number or email. */
  identifier: string;
  password: string;
}

export interface PatientSetupPasswordRequestInput {
  /** Mobile number or email. */
  identifier?: string;
  email?: string;
}

export interface PatientSetupPasswordResendInput {
  patientId: string;
}

/**
 * By email: `email` + `code`. By mobile: the `verificationToken` from
 * verifyPatientMobileCode + the chosen family member's `patientId`.
 */
export interface PatientSetupPasswordCompleteInput {
  email?: string;
  code?: string;
  verificationToken?: string;
  patientId?: string;
  newPassword: string;
}

export type PatientResetPasswordInput = PatientSetupPasswordCompleteInput;

export interface PatientMobileVerification {
  verificationToken: string;
  profiles: Array<{
    patientId: string;
    fullName: string;
    patientNumber: string | null;
    relation: string | null;
    hasPassword: boolean;
  }>;
}

/** Check the code sent to a mobile number; lists everyone registered on it. */
export async function verifyPatientMobileCode(input: {
  phone: string;
  code: string;
  purpose: "password_setup" | "password_reset";
}): Promise<PatientMobileVerification> {
  return clientApi<PatientMobileVerification>(
    ApiEndpoints.PatientAuth.VerifyMobileCode,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
}

export async function registerPatientWithOtp(input: {
  email: string;
  fullName?: string;
}): Promise<PatientAuthChallengeResponse> {
  return clientApi<PatientAuthChallengeResponse>(
    ApiEndpoints.PatientAuth.Register,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
}

export async function verifyPatientRegistrationOtp(input: {
  patientId: string;
  code: string;
}): Promise<PatientAuthChallengeResponse> {
  return clientApi<PatientAuthChallengeResponse>(
    ApiEndpoints.PatientAuth.VerifyRegisterOtp,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
}

export async function loginPatientWithPassword(
  input: PatientPasswordLoginInput,
): Promise<PatientAuthChallengeResponse> {
  return clientApi<PatientAuthChallengeResponse>(
    ApiEndpoints.PatientAuth.Login,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
}

export async function requestPatientPasswordSetup(
  input: PatientSetupPasswordRequestInput,
): Promise<PatientAuthChallengeResponse> {
  return clientApi<PatientAuthChallengeResponse>(
    ApiEndpoints.PatientAuth.RequestSetupPassword,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
}

export async function resendPatientPasswordSetupCode(
  input: PatientSetupPasswordResendInput,
): Promise<PatientAuthChallengeResponse> {
  return clientApi<PatientAuthChallengeResponse>(
    ApiEndpoints.PatientAuth.ResendSetupPassword,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
}

export async function completePatientPasswordSetup(
  input: PatientSetupPasswordCompleteInput,
): Promise<PatientAuthChallengeResponse> {
  return clientApi<PatientAuthChallengeResponse>(
    ApiEndpoints.PatientAuth.CompleteSetupPassword,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
}

export async function requestPatientPasswordReset(input: {
  identifier?: string;
  email?: string;
}): Promise<PatientAuthChallengeResponse> {
  return clientApi<PatientAuthChallengeResponse>(
    ApiEndpoints.PatientAuth.ForgotPassword,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
}

export async function resetPatientPassword(
  input: PatientResetPasswordInput,
): Promise<PatientAuthChallengeResponse> {
  return clientApi<PatientAuthChallengeResponse>(
    ApiEndpoints.PatientAuth.ResetPassword,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
}

export async function logoutPatientSession(): Promise<{ loggedOut: boolean }> {
  return clientApi<{ loggedOut: boolean }>(ApiEndpoints.PatientAuth.Logout, {
    method: "POST",
  });
}
