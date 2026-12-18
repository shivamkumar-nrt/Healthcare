"use client";
import { useEffect, useRef, useState } from "react";
import { CalendarClock, CheckCircle2, CircleAlert, Loader2, Truck } from "lucide-react";
import { ApiEndpoints } from "@/config/api";
import { compactMobile, isIndianMobile } from "@/lib/india-mobile";

/**
 * What a patient sees after tapping the confirm link in a refill reminder.
 *
 * Three things this page is careful about, all for the same reason — the
 * person opening it is not signed in and may not be the patient at all:
 *
 *  - **It shows almost nothing.** The medicine name, which the message they
 *    just tapped already told them, and no name, number or prescription
 *    detail. Anybody who forwards the message can open this page.
 *  - **It confirms once.** WhatsApp fetches a URL to build its link preview
 *    before a human touches it, so the request has to be safe to repeat — the
 *    server is idempotent and this page never fires twice for one mount.
 *  - **A dead link reads as a dead link**, not as an error. Expired, unknown
 *    and already-used all say the same friendly thing, because the patient
 *    cannot act on the difference and the difference is not theirs to know.
 */

type ConfirmState =
  | { status: "working" }
  | {
      status: "confirmed";
      medicineName: string;
      alreadyDone: boolean;
      /** The clinic delivers and the request is still waiting at the counter. */
      canDeliver: boolean;
    }
  | { status: "review"; medicineName: string }
  | { status: "failed"; message: string };

/**
 * Switching the confirmed refill to home delivery. Nothing about the patient
 * is shown or prefilled — this page needs no sign-in — so the patient types
 * the address and proves the link is theirs with their registered mobile.
 */
type DeliveryState =
  | { step: "offer" }
  | { step: "form"; error: string | null; sending: boolean }
  | { step: "done" };

export function RefillConfirmPage({ token }: { token: string }) {
  const [state, setState] = useState<ConfirmState>({ status: "working" });
  const [delivery, setDelivery] = useState<DeliveryState>({ step: "offer" });
  const [address, setAddress] = useState("");
  const [mobile, setMobile] = useState("");

  const sendDelivery = async () => {
    if (address.trim().length < 8) {
      setDelivery({ step: "form", error: "Enter the full delivery address.", sending: false });
      return;
    }
    if (!isIndianMobile(mobile)) {
      setDelivery({ step: "form", error: "Enter your 10-digit mobile number.", sending: false });
      return;
    }
    setDelivery({ step: "form", error: null, sending: true });
    try {
      const response = await fetch(
        `/api${ApiEndpoints.Pharmacy.PublicRefillDelivery(token)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ address: address.trim(), mobile: compactMobile(mobile) }),
        },
      );
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { message?: string | string[] } | null;
        const message = Array.isArray(body?.message) ? body?.message[0] : body?.message;
        setDelivery({
          step: "form",
          error: message ?? "Could not ask for delivery. Please call the pharmacy.",
          sending: false,
        });
        return;
      }
      setDelivery({ step: "done" });
    } catch {
      setDelivery({
        step: "form",
        error: "We could not reach the pharmacy just now. Please try again in a moment.",
        sending: false,
      });
    }
  };
  // React 18 mounts effects twice in development. Without this the page would
  // fire two confirms, which the server tolerates but which would show the
  // patient "already confirmed" on their very first tap.
  const firedRef = useRef(false);

  useEffect(() => {
    if (firedRef.current) return;
    firedRef.current = true;

    let active = true;

    const run = async () => {
      try {
        const response = await fetch(
          `/api${ApiEndpoints.Pharmacy.PublicRefillConfirm(token)}`,
          { method: "POST" },
        );
        const body = (await response.json().catch(() => null)) as {
          data?: { status?: string; medicineName?: string; homeDeliveryAvailable?: boolean };
          message?: string;
        } | null;
        if (!active) return;

        if (!response.ok || !body?.data?.status) {
          setState({
            status: "failed",
            message:
              body?.message ??
              "This refill link is no longer valid. Please call the pharmacy.",
          });
          return;
        }

        // No repeat is left: the pharmacy could not fill it, so the patient
        // is pointed at their doctor instead of told it will be ready.
        if (body.data.status === "review_needed") {
          setState({
            status: "review",
            medicineName: body.data.medicineName ?? "your medicine",
          });
          return;
        }

        setState({
          status: "confirmed",
          medicineName: body.data.medicineName ?? "your medicine",
          alreadyDone: body.data.status === "already_confirmed",
          canDeliver: body.data.homeDeliveryAvailable === true,
        });
      } catch {
        if (!active) return;
        setState({
          status: "failed",
          message:
            "We could not reach the pharmacy just now. Please try again in a moment.",
        });
      }
    };

    void run();

    return () => {
      active = false;
    };
  }, [token]);

  return (
    <main className="min-h-screen flex items-center justify-center px-4 py-10 bg-gray-50 dark:bg-zinc-950">
      <div className="w-full max-w-md rounded-xl border border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-6 py-8 text-center">
        {state.status === "working" ? (
          <>
            <Loader2 className="w-8 h-8 mx-auto mb-3 animate-spin text-gray-300 dark:text-zinc-700" />
            <p className="text-sm text-gray-500 dark:text-zinc-400">
              Letting the pharmacy know&hellip;
            </p>
          </>
        ) : state.status === "confirmed" ? (
          <>
            <CheckCircle2 className="w-10 h-10 mx-auto mb-3 text-emerald-500" />
            <h1
              className="text-lg text-gray-900 dark:text-white"
              style={{ fontWeight: 600 }}
            >
              {state.alreadyDone ? "Already confirmed" : "Refill confirmed"}
            </h1>
            <p className="text-sm text-gray-500 dark:text-zinc-400 mt-2">
              The pharmacy has your request for{" "}
              <span className="text-gray-900 dark:text-white">
                {state.medicineName}
              </span>
              .{" "}
              {delivery.step === "done"
                ? "They will send it to the address you gave."
                : "They will have it ready for collection."}
            </p>
            <p className="text-xs text-gray-400 dark:text-zinc-500 mt-4">
              {delivery.step === "done"
                ? "The pharmacy arranges the delivery and will tell you about any charge."
                : "Nothing has been charged. You can pay when you collect."}
            </p>

            {state.canDeliver && delivery.step === "offer" && (
              <button
                type="button"
                onClick={() => setDelivery({ step: "form", error: null, sending: false })}
                className="mt-5 inline-flex items-center gap-2 rounded-lg border border-gray-200 dark:border-zinc-700 px-4 py-2 text-sm text-gray-800 dark:text-zinc-200 hover:bg-gray-50 dark:hover:bg-zinc-800"
                style={{ fontWeight: 600 }}
              >
                <Truck className="h-4 w-4" /> Send it home instead
              </button>
            )}

            {delivery.step === "form" && (
              <div className="mt-5 space-y-3 text-left">
                <label className="block text-xs text-gray-600 dark:text-zinc-400">
                  Delivery address
                  <textarea
                    rows={3}
                    maxLength={500}
                    value={address}
                    onChange={(event) => setAddress(event.target.value)}
                    placeholder="House / flat, street, area, city, pincode"
                    className="mt-1 w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
                  />
                </label>
                <label className="block text-xs text-gray-600 dark:text-zinc-400">
                  Your registered mobile number
                  <input
                    type="tel"
                    inputMode="numeric"
                    maxLength={14}
                    value={mobile}
                    onChange={(event) => setMobile(event.target.value.replace(/[^0-9+\s-]/g, ""))}
                    placeholder="The number this reminder came to"
                    className="mt-1 w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
                  />
                </label>
                {delivery.error && (
                  <p className="text-xs text-red-600 dark:text-red-400" role="alert">
                    {delivery.error}
                  </p>
                )}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setDelivery({ step: "offer" })}
                    className="flex-1 rounded-lg border border-gray-200 dark:border-zinc-700 px-4 py-2 text-sm text-gray-700 dark:text-zinc-300"
                  >
                    Keep pickup
                  </button>
                  <button
                    type="button"
                    disabled={delivery.sending}
                    onClick={() => void sendDelivery()}
                    className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm text-white disabled:opacity-60"
                    style={{ fontWeight: 600 }}
                  >
                    {delivery.sending && <Loader2 className="h-4 w-4 animate-spin" />}
                    Send it home
                  </button>
                </div>
              </div>
            )}
          </>
        ) : state.status === "review" ? (
          <>
            <CalendarClock className="w-10 h-10 mx-auto mb-3 text-amber-500" />
            <h1
              className="text-lg text-gray-900 dark:text-white"
              style={{ fontWeight: 600 }}
            >
              A doctor&apos;s review is needed
            </h1>
            <p className="text-sm text-gray-500 dark:text-zinc-400 mt-2">
              Your prescription for{" "}
              <span className="text-gray-900 dark:text-white">
                {state.medicineName}
              </span>{" "}
              has no repeats left, so the pharmacy cannot refill it. Please
              book a review with your doctor for a new prescription.
            </p>
          </>
        ) : (
          <>
            <CircleAlert className="w-10 h-10 mx-auto mb-3 text-amber-500" />
            <h1
              className="text-lg text-gray-900 dark:text-white"
              style={{ fontWeight: 600 }}
            >
              This link did not work
            </h1>
            <p className="text-sm text-gray-500 dark:text-zinc-400 mt-2">
              {state.message}
            </p>
          </>
        )}
      </div>
    </main>
  );
}
