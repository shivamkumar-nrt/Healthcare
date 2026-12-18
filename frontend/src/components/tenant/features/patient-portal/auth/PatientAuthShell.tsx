"use client";

import Link from "next/link";
import { ArrowLeft, HeartPulse } from "lucide-react";

export function PatientAuthShell({
  title,
  description,
  backHref,
  backLabel,
  children,
}: {
  title: string;
  description: string;
  backHref?: string;
  backLabel?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen w-full flex bg-white dark:bg-black">
      <div
        className="hidden lg:flex lg:w-1/2 xl:w-3/5 relative overflow-hidden p-12 flex-col justify-between"
        style={{ backgroundColor: "var(--brand-primary)" }}
      >
        <div className="absolute inset-0 opacity-10">
          <div className="absolute top-0 left-0 w-96 h-96 bg-white rounded-full -translate-x-1/2 -translate-y-1/2" />
          <div className="absolute bottom-0 right-0 w-96 h-96 bg-white rounded-full translate-x-1/2 translate-y-1/2" />
        </div>

        <div className="relative z-10">
          <div className="flex items-center gap-3 mb-12">
            <div className="w-12 h-12 bg-white/20 backdrop-blur-sm rounded-xl flex items-center justify-center">
              <HeartPulse className="w-6 h-6 text-white" />
            </div>
            <span className="text-2xl font-bold text-white">
              Klinivate Patient
            </span>
          </div>

          <div className="max-w-lg">
            <h1 className="text-4xl xl:text-5xl font-bold text-white mb-6 leading-tight">
              {title}
            </h1>
            <p className="text-lg text-white/90 leading-relaxed">
              {description}
            </p>
          </div>
        </div>

        <div className="relative z-10">
          <p className="text-white/70 text-sm">
            &copy; {new Date().getFullYear()} Klinivate. All rights reserved.
          </p>
        </div>
      </div>

      <div className="flex-1 flex items-center justify-center p-6 md:p-12 bg-white dark:bg-black relative overflow-hidden">
        <div
          className="lg:hidden absolute top-0 left-0 right-0 h-1/2 overflow-hidden"
          style={{ backgroundColor: "var(--brand-primary)" }}
        >
          <div className="absolute inset-0 opacity-10">
            <div className="absolute top-0 right-0 w-64 h-64 bg-white rounded-full translate-x-1/2 -translate-y-1/2" />
            <div className="absolute top-1/2 left-0 w-48 h-48 bg-white rounded-full -translate-x-1/2" />
          </div>
        </div>

        <div className="w-full max-w-md relative z-10">
          <div className="lg:hidden text-center mb-8 pt-12">
            <div className="w-20 h-20 mx-auto bg-white/20 backdrop-blur-lg rounded-2xl flex items-center justify-center mb-4 shadow-xl border border-white/30">
              <HeartPulse className="w-10 h-10 text-white drop-shadow-lg" />
            </div>
            <h1
              className="text-2xl font-bold text-white mb-3"
              style={{ textShadow: "0 2px 10px rgba(0,0,0,0.3)" }}
            >
              {title}
            </h1>
          </div>

          <div className="bg-white dark:bg-black rounded-2xl p-6 md:p-8">
            {backHref ? (
              <Link
                href={backHref}
                className="flex items-center gap-2 text-gray-600 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white mb-6 transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
                <span className="text-sm">{backLabel ?? "Back"}</span>
              </Link>
            ) : null}

            <div className="mb-8 hidden lg:block">
              <h2 className="text-2xl md:text-3xl font-bold text-gray-900 dark:text-white mb-2">
                {title}
              </h2>
              <p className="text-gray-600 dark:text-zinc-400">{description}</p>
            </div>

            {children}
          </div>
        </div>
      </div>
    </div>
  );
}
