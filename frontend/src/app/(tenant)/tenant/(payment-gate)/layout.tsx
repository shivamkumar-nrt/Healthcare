"use client";

import { Toaster } from "@/components/ui/sonner";

export default function PaymentGateLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      {children}
      <Toaster position="bottom-right" richColors />
    </>
  );
}
