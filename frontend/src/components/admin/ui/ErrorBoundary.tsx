"use client";

import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { AlertCircle, Home, ArrowLeft } from "lucide-react";

export function ErrorBoundary({
  error,
}: {
  error?: Error & { digest?: string };
}) {
  const router = useRouter();
  const statusText =
    (error as (Error & { statusText?: string }) | undefined)?.statusText ?? "";


  return (
    <div className="min-h-screen bg-white dark:bg-black flex items-center justify-center p-4">
      <div className="max-w-md w-full text-center">
        <div className="w-16 h-16 rounded-full bg-red-500/10 flex items-center justify-center mx-auto mb-4">
          <AlertCircle className="w-8 h-8 text-red-600 dark:text-red-400" />
        </div>

        <h1 className="text-2xl font-semibold text-gray-900 dark:text-white mb-2">
          Oops! Something went wrong
        </h1>

        <p className="text-sm text-gray-600 dark:text-zinc-400 mb-6">
          {statusText || error?.message || "An unexpected error occurred"}
        </p>

        <div className="flex gap-3 justify-center">
          <Button
            variant="outline"
            onClick={() => router.back()}
            className="border-gray-200 dark:border-zinc-800"
          >
            <ArrowLeft className="w-4 h-4 mr-2" />
            Go Back
          </Button>

          <Button
            onClick={() => router.push("/dashboard")}
            className="bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white"
          >
            <Home className="w-4 h-4 mr-2" />
            Go Home
          </Button>
        </div>

        {process.env.NODE_ENV === "development" && error?.stack && (
          <div className="mt-8 p-4 bg-gray-100 dark:bg-zinc-900 rounded-lg text-left">
            <p className="text-xs font-mono text-gray-600 dark:text-zinc-400 break-all">
              {error.stack}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
