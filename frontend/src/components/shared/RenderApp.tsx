"use client";

import type { ReactNode } from "react";
import { AppBackdrop } from "@/components/shared/AppBackdrop";
import { MotionEffects } from "@/components/shared/MotionEffects";

/** Signed-in apps wrapper: reference-UI backdrop + pointer effects + `.render-app` styles. */
export function RenderApp({ children }: { children: ReactNode }) {
  return (
    <div className="render-app contents">
      <AppBackdrop />
      <MotionEffects />
      {children}
    </div>
  );
}
