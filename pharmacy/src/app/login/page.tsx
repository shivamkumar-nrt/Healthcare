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
import BurnText from '@/components/BurnText';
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
    <div className="min-h-screen bg-background text-foreground grid lg:grid-cols-2 relative">
      {/* Photo panel: hospital reception, soft dark wash, burn-in headline */}
      <aside className="relative hidden lg:flex flex-col justify-between overflow-hidden bg-[#0d0d0d] text-white p-10">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={withBasePath('/marketing/hospital-reception.jpg')}
          alt=""
          className="rd-kenburns absolute inset-0 h-full w-full object-cover opacity-70"
        />
        <div className="absolute inset-0 bg-linear-to-t from-black/85 via-black/35 to-black/20" />
        <div
          aria-hidden
          className="absolute inset-0"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgb(255 255 255 / 0.05) 1px, transparent 1px), linear-gradient(to bottom, rgb(255 255 255 / 0.05) 1px, transparent 1px)',
            backgroundSize: '64px 64px',
          }}
        />
        <div className="relative flex items-center gap-2">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-sm bg-white text-black">
            <Pill className="h-4 w-4 stroke-[2.5]" />
          </span>
          <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-white/80">
            {identity.appName} · Pharmacy
          </span>
        </div>
        <div className="relative max-w-lg space-y-4 rd-hero">
          <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-white/60">
            Counter · Stock · Compliance
          </p>
          <h1 className="text-4xl xl:text-5xl font-medium leading-[1.05] tracking-[-0.03em] text-white">
            <BurnText text="Every batch, bill and shelf — in one calm counter." delay={150} />
          </h1>
          <p className="text-sm text-white/70 max-w-md">
            Dispense faster, keep expiry and Schedule H1 records straight, and close the day with
            figures you can trust.
          </p>
        </div>
      </aside>

      {/* Form panel */}
      <main className="relative flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-sm space-y-7 rd-stagger">
          <div className="space-y-2">
            <div className="flex items-center gap-2 lg:hidden">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-sm bg-foreground text-background">
                <Pill className="h-4 w-4 stroke-[2.5]" />
              </span>
            </div>
            <h1 className="text-2xl font-medium tracking-[-0.03em] text-foreground">
              {identity.appName} <span className="text-primary-emphasis">Pharmacy</span>
            </h1>
            <p className="text-xs text-muted-foreground tabular-nums">
              Signed in with your {identity.appName} clinic account
            </p>
          </div>

          {/* Underline tabs: show where the sign-in is, not a second way in */}
          <div role="presentation" className="flex gap-6 border-b border-border text-xs">
            {[
              { label: 'Sign in', active: stage === 'CREDENTIALS' },
              { label: 'Verify', active: stage !== 'CREDENTIALS' },
            ].map((tab) => (
              <span
                key={tab.label}
                aria-current={tab.active ? 'step' : undefined}
                className={`-mb-px border-b-2 pb-2 font-mono text-[11px] uppercase tracking-[0.1em] ${
                  tab.active
                    ? 'border-foreground text-foreground'
                    : 'border-transparent text-muted-foreground'
                }`}
              >
                {tab.label}
              </span>
            ))}
          </div>

          {error && (
            <div className="flex gap-2 items-start p-3 rounded-sm border border-danger/40 bg-danger/10 text-danger-emphasis text-xs">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
          {notice && !error && (
            <div className="flex gap-2 items-start p-3 rounded-sm border border-primary/40 bg-primary/10 text-primary-emphasis text-xs">
              <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{notice}</span>
            </div>
          )}

          {stage === 'CREDENTIALS' ? (
            <form onSubmit={onSubmitCredentials} className="space-y-4 text-xs">
              <div>
                <label
                  htmlFor="email"
                  className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground block mb-1.5"
                >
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
                    className="w-full bg-background border border-border rounded-sm pl-9 pr-3 py-2.5 text-foreground focus:border-foreground focus:outline-hidden"
                    required
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="password"
                  className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground block mb-1.5"
                >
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
                    className="w-full bg-background border border-border rounded-sm pl-9 pr-3 py-2.5 text-foreground tabular-nums focus:border-foreground focus:outline-hidden"
                    required
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="rd-btn w-full py-3 bg-primary disabled:opacity-60 text-primary-foreground font-medium rounded-sm text-sm flex items-center justify-center gap-2"
              >
                {isSubmitting ? 'Authenticating…' : 'Secure Sign In'}
                {!isSubmitting && <ArrowRight className="w-4 h-4" />}
              </button>

              <div className="text-center">
                <button
                  type="button"
                  onClick={openForgotPassword}
                  className="text-[11px] font-medium text-muted-foreground hover:text-primary-emphasis"
                >
                  Forgot password?
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={onSubmitOtp} className="space-y-4 text-xs">
              <div>
                <label
                  htmlFor="otp"
                  className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground block mb-1.5"
                >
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
                  className="w-full bg-background border border-border rounded-sm px-3 py-3 text-foreground tabular-nums text-center text-2xl tracking-[0.5em] focus:border-foreground focus:outline-hidden"
                  required
                />
              </div>

              <button
                type="submit"
                disabled={isSubmitting || !isCompleteOtp(otp)}
                className="rd-btn w-full py-3 bg-primary disabled:opacity-60 text-primary-foreground font-medium rounded-sm text-sm flex items-center justify-center gap-2"
              >
                {isSubmitting ? 'Verifying…' : 'Verify & Enter'}
              </button>

              <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                <button
                  type="button"
                  onClick={restart}
                  className="hover:text-foreground font-medium flex items-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" /> Use a different account
                </button>
                {stage === 'OTP' && (
                  <button
                    type="button"
                    onClick={onResend}
                    disabled={isSubmitting || resendCooldown > 0}
                    className="hover:text-primary-emphasis font-medium disabled:opacity-50"
                  >
                    {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend code'}
                  </button>
                )}
              </div>
            </form>
          )}

          <div className="p-3 bg-card rounded-sm border border-border text-[11px] text-muted-foreground space-y-1 tabular-nums">
            <div className="font-mono uppercase tracking-[0.08em] text-primary-emphasis flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5" /> Encrypted credentials · HTTP-only session
            </div>
            <div>
              Your pharmacy permissions come from your Klinivate role. Ask your clinic admin if a
              screen is unavailable.
            </div>
          </div>
        </div>
      </main>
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
