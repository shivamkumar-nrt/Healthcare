'use client';

import React, { Suspense, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowRight,
  KeyRound,
  Mail,
  Pill,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import { authService, LoginResponse } from '@/lib/authService';
import { withBasePath } from '@/lib/basePath';
import { useBrandIdentity } from '@/lib/themeContext';
import { resolveEmrUrl, resolvePasswordChangeUrl } from '@/lib/emrHome';
import { apiPost } from '@/lib/http';
import {
  checkPharmacyAccess,
  PHARMACY_ACCESS_DENIED,
  PHARMACY_ACCESS_DENIED_MESSAGE,
} from '@/lib/pharmacyAccess';
import {
  isCompleteOtp,
  MAX_EMAIL_LENGTH,
  MAX_PASSWORD_LENGTH,
  RESEND_COOLDOWN_SECONDS,
  validateCredentials,
} from '@/lib/loginValidation';

type Stage = 'CREDENTIALS' | 'OTP' | 'AUTH_APP';

function safeNextPath(raw: string | null): string {
  // Only same-origin paths. An absolute or protocol-relative URL here would
  // turn the login screen into an open redirect.
  if (!raw || !raw.startsWith('/') || raw.startsWith('//')) return '/';
  return raw;
}

function LoginScreen() {
  const identity = useBrandIdentity();
  const searchParams = useSearchParams();
  const nextPath = safeNextPath(searchParams.get('next'));

  const [stage, setStage] = useState<Stage>('CREDENTIALS');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [userId, setUserId] = useState<string | null>(null);
  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [otpChannel, setOtpChannel] = useState<'email' | 'sms'>('email');

  const [isSubmitting, setIsSubmitting] = useState(false);
  // Sent back from inside the app (signed in through the EMR) with no pharmacy here.
  const [error, setError] = useState<string | null>(
    searchParams.get('denied') === PHARMACY_ACCESS_DENIED ? PHARMACY_ACCESS_DENIED_MESSAGE : null,
  );
  const [notice, setNotice] = useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);

  const otpInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (stage !== 'CREDENTIALS') otpInputRef.current?.focus();
  }, [stage]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((value) => (value > 0 ? value - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  const completeSignIn = async () => {
    // A hospital user whose every branch is run by an outside operator (or
    // has no pharmacy) has nothing here: signed out again, and told so,
    // instead of being let into an empty app.
    if (!(await checkPharmacyAccess())) {
      await apiPost('/auth/logout').catch(() => undefined);
      setStage('CREDENTIALS');
      setOtp('');
      setNotice(null);
      setError(PHARMACY_ACCESS_DENIED_MESSAGE);
      return;
    }
    // A full navigation, not router.push: the session cookie was just set on
    // this response and the middleware has to see it on the next request.
    // `nextPath` is an app path; the browser needs it under the base path.
    window.location.href = withBasePath(nextPath);
  };

  const handleChallenge = async (response: LoginResponse) => {
    switch (response.challengeType) {
      case 'LOGIN_SUCCESS':
        await completeSignIn();
        return;

      case 'EMAIL_OTP_CHALLENGE':
      case 'SMS_OTP_CHALLENGE': {
        if (!response.userId) {
          setError('The server asked for a code but did not say who for. Try again.');
          return;
        }
        setUserId(response.userId);
        setOtpChannel(response.challengeType === 'SMS_OTP_CHALLENGE' ? 'sms' : 'email');
        setStage('OTP');
        setResendCooldown(RESEND_COOLDOWN_SECONDS);
        // The server says where the code really went (a masked mobile, or
        // email because the clinic has no SMS set up).
        setNotice(
          response.message ||
            (response.challengeType === 'SMS_OTP_CHALLENGE'
              ? 'A 6-digit code has been sent to the mobile number on your profile.'
              : 'A 6-digit code has been sent to your registered email.'),
        );
        return;
      }

      case 'AUTH_APP_CHALLENGE': {
        if (!response.challengeToken) {
          setError('Authenticator challenge is missing its token. Try again.');
          return;
        }
        setChallengeToken(response.challengeToken);
        setStage('AUTH_APP');
        setNotice('Enter the current code from your authenticator app.');
        return;
      }

      case 'AUTH_APP_ENROLL_REQUIRED':
        setError(
          'Your account needs an authenticator app set up. Complete that in the main Klinivate app, then sign in here.',
        );
        return;

      case 'PASSWORD_CHANGE_REQUIRED': {
        const changeUrl = resolvePasswordChangeUrl(window.location, response.challengeToken, response.tenantSlug);
        if (changeUrl) {
          window.location.href = changeUrl;
          return;
        }
        setError(
          'Your password must be changed before you can sign in. Do that in the main Klinivate app, then return here.',
        );
        return;
      }

      case 'ONBOARDING_REQUIRED':
        setError('This account has not finished onboarding yet.');
        return;

      default:
        setError(response.message || 'Sign-in could not be completed.');
    }
  };

  const onSubmitCredentials = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    const problem = validateCredentials(email, password);
    if (problem) {
      setError(problem);
      return;
    }
    setIsSubmitting(true);
    try {
      await handleChallenge(await authService.login(email.trim(), password));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const onSubmitOtp = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!isCompleteOtp(otp.trim())) {
      setError('Enter the 6-digit code.');
      return;
    }
    setNotice(null);
    setIsSubmitting(true);
    try {
      const response =
        stage === 'AUTH_APP' && challengeToken
          ? await authService.verifyAuthenticator(challengeToken, otp.trim())
          : await authService.verifyOtp(userId ?? '', otp.trim());
      await handleChallenge(response);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
      setOtp('');
    } finally {
      setIsSubmitting(false);
    }
  };

  const onResend = async () => {
    if (!userId || resendCooldown > 0) return;
    setError(null);
    setIsSubmitting(true);
    try {
      const response = await authService.resendOtp(userId, otpChannel);
      if (response?.channel) setOtpChannel(response.channel);
      setNotice(response?.message || 'A new code has been sent.');
      // Only after a send that worked: a failed one can be retried at once.
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not resend the code.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Password recovery lives in the EMR, on the host the operator is on.
  const openForgotPassword = () => {
    const url = resolveEmrUrl(window.location, '/forgot-password');
    if (url) {
      window.location.href = url;
    } else {
      setError('Open the main Klinivate app to reset your password.');
    }
  };

  const restart = () => {
    setStage('CREDENTIALS');
    setOtp('');
    setUserId(null);
    setChallengeToken(null);
    setError(null);
    setNotice(null);
    setResendCooldown(0);
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-4 relative overflow-hidden">
      <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-primary/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-info/10 rounded-full blur-3xl pointer-events-none" />

      <div className="max-w-md w-full p-8 rounded-3xl border border-border shadow-2xl relative z-10 space-y-6 bg-card">
        <div className="text-center space-y-2">
          <div className="inline-flex p-3 bg-primary rounded-2xl shadow-lg mb-2">
            <Pill className="w-8 h-8 text-foreground stroke-[2.5]" />
          </div>
          <h1 className="text-2xl font-black tracking-tight text-foreground">
            {identity.appName} <span className="text-primary-emphasis">Pharmacy</span>
          </h1>
          <p className="text-xs text-muted-foreground tabular-nums">
            Signed in with your {identity.appName} clinic account
          </p>
        </div>

        {error && (
          <div className="flex gap-2 items-start p-3 rounded-xl border border-danger/40 bg-danger/10 text-danger-emphasis text-xs">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}
        {notice && !error && (
          <div className="flex gap-2 items-start p-3 rounded-xl border border-primary/40 bg-primary/10 text-primary-emphasis text-xs">
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{notice}</span>
          </div>
        )}

        {stage === 'CREDENTIALS' ? (
          <form onSubmit={onSubmitCredentials} className="space-y-4 text-xs">
            <div>
              <label htmlFor="email" className="text-foreground font-bold block mb-1">
                Work Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-muted-foreground absolute left-3 top-3" />
                <input
                  id="email"
                  type="email"
                  autoComplete="username"
                  maxLength={MAX_EMAIL_LENGTH}
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="pharmacist@yourclinic.in"
                  className="w-full bg-background border border-border rounded-xl pl-9 pr-3 py-2.5 text-foreground font-bold focus:border-primary focus:outline-hidden"
                  required
                />
              </div>
            </div>

            <div>
              <label htmlFor="password" className="text-foreground font-bold block mb-1">
                Password
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-muted-foreground absolute left-3 top-3" />
                <input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  maxLength={MAX_PASSWORD_LENGTH}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="••••••••"
                  className="w-full bg-background border border-border rounded-xl pl-9 pr-3 py-2.5 text-foreground tabular-nums focus:border-primary focus:outline-hidden"
                  required
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-3 bg-primary disabled:opacity-60 text-primary-foreground font-black rounded-xl text-sm flex items-center justify-center gap-2 shadow-xl transition-all active:scale-95"
            >
              {isSubmitting ? 'Authenticating…' : 'Secure Sign In'}
              {!isSubmitting && <ArrowRight className="w-4 h-4 stroke-3" />}
            </button>

            <div className="text-center">
              <button
                type="button"
                onClick={openForgotPassword}
                className="text-[11px] font-bold text-muted-foreground hover:text-primary-emphasis"
              >
                Forgot password?
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={onSubmitOtp} className="space-y-4 text-xs">
            <div>
              <label htmlFor="otp" className="text-foreground font-bold block mb-1">
                {stage === 'AUTH_APP' ? 'Authenticator Code' : 'Verification Code'}
              </label>
              <input
                id="otp"
                ref={otpInputRef}
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]*"
                maxLength={6}
                value={otp}
                onChange={(event) => setOtp(event.target.value.replace(/\D/g, ''))}
                placeholder="000000"
                className="w-full bg-background border border-border rounded-xl px-3 py-3 text-foreground tabular-nums text-center text-2xl tracking-[0.5em] focus:border-primary focus:outline-hidden"
                required
              />
            </div>

            <button
              type="submit"
              disabled={isSubmitting || !isCompleteOtp(otp)}
              className="w-full py-3 bg-primary disabled:opacity-60 text-primary-foreground font-black rounded-xl text-sm flex items-center justify-center gap-2 shadow-xl transition-all active:scale-95"
            >
              {isSubmitting ? 'Verifying…' : 'Verify & Enter'}
            </button>

            <div className="flex items-center justify-between text-[11px] text-muted-foreground">
              <button
                type="button"
                onClick={restart}
                className="hover:text-foreground font-bold flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" /> Use a different account
              </button>
              {stage === 'OTP' && (
                <button
                  type="button"
                  onClick={onResend}
                  disabled={isSubmitting || resendCooldown > 0}
                  className="hover:text-primary-emphasis font-bold disabled:opacity-50"
                >
                  {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend code'}
                </button>
              )}
            </div>
          </form>
        )}

        <div className="p-3 bg-background rounded-xl border border-border text-[11px] text-muted-foreground space-y-1 tabular-nums">
          <div className="text-primary-emphasis font-bold flex items-center gap-1">
            <ShieldCheck className="w-3.5 h-3.5" /> ENCRYPTED CREDENTIALS · HTTP-ONLY SESSION
          </div>
          <div>
            Your pharmacy permissions come from your Klinivate role. Ask your clinic admin if a
            screen is unavailable.
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-background" />}>
      <LoginScreen />
    </Suspense>
  );
}
