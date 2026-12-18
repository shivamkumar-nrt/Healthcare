"use client";

import type { ReactNode } from "react";
import { useEffect, useRef } from "react";
import { LockKeyhole, CreditCard } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

const MUTATING_LABEL_PATTERN =
  /\b(create|add|edit|delete|remove|save|submit|update|upload|send|process|approve|reject|refund|book|schedule|start|complete|issue|dispense|record|mark|cancel)\b/i;
const READ_ACTION_PATTERN =
  /\b(view|open|back|search|filter|refresh|reload|download|print|export|preview|close|renew subscription|manage plan)\b/i;
const MUTATING_ROUTE_PATTERN =
  /\/(create|edit|new|delete|remove|upload|refund|approve|reject|process|book|schedule|start|complete|cancel)(?:[/?#]|$)/i;
const READ_EXACT_LABELS = new Set(["cancel", "close", "back", "refresh"]);

function getActionText(element: HTMLElement): string {
  return [
    element.getAttribute("aria-label"),
    element.getAttribute("title"),
    element.getAttribute("data-readonly-action"),
    element.textContent,
    element instanceof HTMLAnchorElement ? element.getAttribute("href") : null,
  ]
    .filter(Boolean)
    .join(" ")
    .trim();
}

function isProbablyMutatingControl(element: HTMLElement): boolean {
  if (element.closest("[data-readonly-allow='true']")) {
    return false;
  }

  const actionText = getActionText(element);
  if (!actionText) {
    return false;
  }

  if (READ_EXACT_LABELS.has(actionText.toLowerCase())) {
    return false;
  }

  if (READ_ACTION_PATTERN.test(actionText)) {
    return false;
  }

  if (
    element instanceof HTMLAnchorElement &&
    MUTATING_ROUTE_PATTERN.test(element.getAttribute("href") ?? "")
  ) {
    return true;
  }

  return MUTATING_LABEL_PATTERN.test(actionText);
}

function notifyReadOnlyBlock() {
  toast.error("Subscription paused. Renew to make changes.");
}

export function SubscriptionPausedPanel() {
  const router = useRouter();

  return (
    <div className="sticky top-0 z-40 flex flex-col gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-100 sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 items-start gap-2">
        <LockKeyhole className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-300" />
        <div className="min-w-0">
          <div className="text-sm font-semibold">Subscription paused</div>
          <div className="text-xs text-amber-800 dark:text-amber-200/80">
            Data is read-only until the subscription is renewed.
          </div>
        </div>
      </div>
      <Button
        data-readonly-allow="true"
        size="sm"
        className="h-8 shrink-0 bg-amber-600 text-white hover:bg-amber-700"
        onClick={() => router.push("/billing/subscription")}
      >
        <CreditCard className="h-3.5 w-3.5" />
        Renew subscription
      </Button>
    </div>
  );
}

export function SubscriptionReadOnlyBoundary({
  children,
  enabled,
}: {
  children: ReactNode;
  enabled: boolean;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const pathname = usePathname() ?? "/";
  const isSubscriptionPage =
    pathname.startsWith("/billing/subscription") ||
    pathname.startsWith("/tenant-dashboard/billing/subscription");

  useEffect(() => {
    if (!enabled) {
      return;
    }

    const handleApiBlock = (event: Event) => {
      const detail = (event as CustomEvent<{ message?: string }>).detail;
      toast.error(
        detail?.message ?? "Subscription paused. Renew to make changes.",
      );
    };

    window.addEventListener("subscription-read-only-blocked", handleApiBlock);
    return () => {
      window.removeEventListener(
        "subscription-read-only-blocked",
        handleApiBlock,
      );
    };
  }, [enabled]);

  useEffect(() => {
    if (!enabled || isSubscriptionPage || !containerRef.current) {
      return;
    }

    const container = containerRef.current;
    const selector =
      "button,a,[role='button'],[role='menuitem'],input[type='button'],input[type='submit']";
    const markControls = () => {
      container.querySelectorAll<HTMLElement>(selector).forEach((control) => {
        const shouldBlock = isProbablyMutatingControl(control);
        if (shouldBlock) {
          control.setAttribute("aria-disabled", "true");
          control.setAttribute("data-readonly-blocked", "true");
          control.classList.add("opacity-50", "cursor-not-allowed");
          return;
        }

        if (control.getAttribute("data-readonly-blocked") === "true") {
          control.removeAttribute("aria-disabled");
          control.removeAttribute("data-readonly-blocked");
          control.classList.remove("opacity-50", "cursor-not-allowed");
        }
      });
    };

    markControls();
    const observer = new MutationObserver(markControls);
    observer.observe(container, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
    };
  }, [enabled, isSubscriptionPage, pathname]);

  if (!enabled || isSubscriptionPage) {
    return <>{children}</>;
  }

  return (
    <div
      ref={containerRef}
      data-subscription-readonly="true"
      onClickCapture={(event) => {
        const target = event.target;
        if (!(target instanceof HTMLElement)) {
          return;
        }

        const control = target.closest<HTMLElement>(
          "button,a,[role='button'],[role='menuitem'],input[type='button'],input[type='submit']",
        );
        if (!control || !isProbablyMutatingControl(control)) {
          return;
        }

        event.preventDefault();
        event.stopPropagation();
        notifyReadOnlyBlock();
      }}
      onSubmitCapture={(event) => {
        const target = event.target;
        if (
          target instanceof HTMLElement &&
          target.closest("[data-readonly-allow='true']")
        ) {
          return;
        }

        event.preventDefault();
        event.stopPropagation();
        notifyReadOnlyBlock();
      }}
    >
      {children}
    </div>
  );
}
