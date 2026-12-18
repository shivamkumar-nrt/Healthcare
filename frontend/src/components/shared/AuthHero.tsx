"use client";

import Link from "next/link";
import { Lock } from "lucide-react";
import type { ReactNode } from "react";
import BurnText from "@/components/shared/BurnText";
import { useTheme } from "@/contexts/ThemeContext";

/** Left (7/12) photo panel shared by the admin auth pages. */
export function AuthHero({
  eyebrow,
  headline,
  body,
  bullets,
}: {
  eyebrow: string;
  headline: string;
  body: ReactNode;
  bullets?: string[];
}) {
  const { appName } = useTheme();
  return (
    <>
    <div className="auth-strip lg:hidden">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/marketing/photos/hospital-reception.jpg" alt="" className="auth-hero__img" />
      <div className="auth-hero__shade" />
      <div className="auth-hero__grid" />
      <div className="auth-hero__top">
        <Link href="/" className="auth-hero__logo">
          <span className="auth-hero__logo-mark">
            <Lock className="w-4 h-4" />
          </span>
          {appName}
        </Link>
        <Link href="/" className="auth-hero__home">
          Home
        </Link>
      </div>
      <p className="auth-hero__eyebrow auth-strip__eyebrow">{eyebrow}</p>
    </div>
    <div className="auth-hero hidden lg:flex lg:w-7/12">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/marketing/photos/hospital-reception.jpg"
        alt=""
        className="auth-hero__img"
      />
      <div className="auth-hero__shade" />
      <div className="auth-hero__grid" />

      <div className="auth-hero__top">
        <Link href="/" className="auth-hero__logo">
          <span className="auth-hero__logo-mark">
            <Lock className="w-4 h-4" />
          </span>
          {appName}
        </Link>
        <Link href="/" className="auth-hero__home">
          Home
        </Link>
      </div>

      <div className="auth-hero__content">
        <p className="auth-hero__eyebrow">{eyebrow}</p>
        <h1 className="auth-hero__title">
          <BurnText text={headline} delay={150} />
        </h1>
        <p className="auth-hero__body">{body}</p>
        {bullets && bullets.length > 0 ? (
          <ul className="auth-hero__list">
            {bullets.map((b, i) => (
              <li key={b} style={{ animationDelay: `${700 + i * 100}ms` }}>
                <span className="auth-hero__dot" />
                {b}
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <p className="auth-hero__foot">
        © {new Date().getFullYear()} {appName}. All rights reserved.
      </p>
    </div>
    </>
  );
}
