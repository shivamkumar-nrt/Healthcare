"use client";

import { useState } from "react";
import { Loader2, Mail, MessageCircle, Phone, type LucideIcon } from "lucide-react";
import { toast } from "sonner";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAuth } from "@/contexts/AuthContext";
import { buildWhatsAppShareHref } from "@/lib/phone-format";
import { openBlankShareTab } from "@/lib/whatsapp-share";
import { logPatientCommunication } from "@/services/patient-journey.service";

import { buildAppointmentWhatsAppMessage } from "./ScheduleCalendarContactActions.helpers";
import {
  buildPatientContactOptions,
  type PatientContactChannel,
  type PatientContactOption,
} from "./patient-contact-options.helpers";

/** The booking whose patient is being contacted. */
export interface PatientContactTarget {
  patientId: string;
  patientName: string;
  phone: string | null | undefined;
  email: string | null | undefined;
  /** For the prefilled WhatsApp text: ISO date, 12-hour time, doctor. */
  date: string;
  time: string;
  doctorName: string;
}

const CHANNEL_STYLE: Record<
  PatientContactChannel,
  { icon: LucideIcon; iconClass: string }
> = {
  whatsapp: {
    icon: MessageCircle,
    iconClass: "bg-[#25D366]/15 text-[#128C7E] dark:text-[#25D366]",
  },
  email: {
    icon: Mail,
    iconClass: "bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300",
  },
  call: {
    icon: Phone,
    iconClass:
      "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  },
};

const OPTION_CLASS =
  "flex w-full items-center gap-3 rounded-lg border border-gray-200 dark:border-zinc-800 px-3 py-3 text-left transition-colors";
const OPTION_ENABLED_CLASS =
  "hover:bg-gray-50 dark:hover:bg-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] cursor-pointer";
const OPTION_DISABLED_CLASS = "opacity-50 cursor-not-allowed";

/**
 * The day's list Message icon (19-11-2026): WhatsApp, Email or Call.
 *
 * Email and Call hand off to the device's own mail and phone apps. WhatsApp
 * follows the follow-up reminder's flow: the message is recorded on the
 * patient register first, which is where the server checks WhatsApp consent,
 * and only then is WhatsApp opened with the text prefilled.
 */
export function PatientContactDialog({
  target,
  onOpenChange,
}: {
  target: PatientContactTarget | null;
  onOpenChange: (open: boolean) => void;
}) {
  const { can } = useAuth();
  const [sendingWhatsApp, setSendingWhatsApp] = useState(false);
  // Recording the message needs this; without it WhatsApp would only fail.
  const canRecordMessage = can("call_center", "create");

  const options = target
    ? buildPatientContactOptions({ phone: target.phone, email: target.email })
    : [];

  const close = () => onOpenChange(false);

  const sendWhatsApp = async () => {
    if (!target) return;
    const message = buildAppointmentWhatsAppMessage({
      patientName: target.patientName,
      date: target.date,
      time: target.time,
      doctorName: target.doctorName,
    });
    const href = buildWhatsAppShareHref(target.phone, message);
    if (!href) {
      toast.error("No usable WhatsApp number on file for this patient");
      return;
    }

    // Opened inside the click: a popup opened after an `await` is blocked.
    const shareTab = openBlankShareTab();
    setSendingWhatsApp(true);
    try {
      await logPatientCommunication(target.patientId, {
        channel: "WHATSAPP",
        direction: "OUTBOUND",
        purpose: "CLINICAL",
        title: "Appointment message",
        body: message,
        templateKey: "appointment_message",
      });
      if (shareTab) {
        shareTab.location.href = href;
        toast.success("Recorded — press send in WhatsApp to deliver it");
      } else {
        toast.warning(
          "Recorded, but the browser blocked the WhatsApp tab — allow pop-ups for this site",
        );
      }
      close();
    } catch (error) {
      shareTab?.close();
      toast.error(
        error instanceof Error ? error.message : "Could not record the message",
      );
    } finally {
      setSendingWhatsApp(false);
    }
  };

  const renderOption = (option: PatientContactOption) => {
    const { icon: Icon, iconClass } = CHANNEL_STYLE[option.channel];
    const needsPermission = option.channel === "whatsapp" && !canRecordMessage;
    const reason =
      option.unavailable ??
      (needsPermission ? "Your role cannot record patient messages" : null);
    const busy = option.channel === "whatsapp" && sendingWhatsApp;

    const body = (
      <>
        <span
          className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full ${iconClass}`}
        >
          {busy ? (
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
          ) : (
            <Icon className="h-5 w-5" aria-hidden="true" />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-gray-900 dark:text-white">
            {option.label}
          </span>
          <span className="block truncate text-xs text-gray-500 dark:text-zinc-400">
            {reason ?? option.value}
          </span>
        </span>
      </>
    );

    if (reason || !option.href) {
      return (
        <div
          key={option.channel}
          aria-disabled="true"
          className={`${OPTION_CLASS} ${OPTION_DISABLED_CLASS}`}
        >
          {body}
        </div>
      );
    }

    if (option.channel === "whatsapp") {
      return (
        <button
          key={option.channel}
          type="button"
          disabled={busy}
          onClick={() => void sendWhatsApp()}
          className={`${OPTION_CLASS} ${OPTION_ENABLED_CLASS}`}
        >
          {body}
        </button>
      );
    }

    // mailto: / tel: open the device's own app; the popup has done its job.
    return (
      <a
        key={option.channel}
        href={option.href}
        onClick={close}
        className={`${OPTION_CLASS} ${OPTION_ENABLED_CLASS}`}
      >
        {body}
      </a>
    );
  };

  return (
    <Dialog open={target !== null} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Contact {target?.patientName}</DialogTitle>
          <DialogDescription>Choose how to reach the patient.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">{options.map(renderOption)}</div>
      </DialogContent>
    </Dialog>
  );
}
