"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import {
  HelpCircle,
  Search,
  ChevronDown,
  MessageSquare,
  MessageCircle,
  Phone,
  Mail,
  Clock,
  CalendarDays,
  Receipt,
  Pill,
  User,
  Shield,
  ArrowRight,
  Inbox,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { motion, AnimatePresence } from "motion/react";
import {
  PORTAL_CONTAINER_CLASS,
  PortalPageBand,
  portalViewHref,
} from "@/components/tenant/features/patient-portal/desktop/portal-desktop-ui";
import {
  createPatientSupportTicket,
  getPatientSupportTicket,
  listPatientSupportTickets,
  replyToPatientSupportTicket,
  type PatientSupportTicket,
  type PatientSupportTicketDetail,
} from "@/services/patient-support.service";
import {
  PATIENT_SUPPORT_STATUS,
  canReplyToSupportTicket,
  patientSupportReplySchema,
  patientSupportRequestSchema,
  supportFieldForError,
  type PatientSupportReplyValues,
  type PatientSupportRequestValues,
} from "./patient-support.validation";

const faqs = [
  {
    q: "How do I book an appointment?",
    a: "Use the Book button on your home screen. Pick a clinic and doctor, choose a date and an available slot, and complete the payment.",
    icon: CalendarDays,
  },
  {
    q: "How can I reschedule or cancel my appointment?",
    a: "On Home, open the Consultations chip and click the appointment (or Details on your next appointment). Use Reschedule or Cancel at the top. Cancellations made within 2 hours of the appointment may not be eligible for a refund.",
    icon: CalendarDays,
  },
  {
    q: "Where can I find my invoices?",
    a: "On Home, open the Payments chip. Every paid and pending invoice is listed there, and each one opens with a PDF you can download or print.",
    icon: Receipt,
  },
  {
    q: "How do I view my prescriptions?",
    a: "On Home, open the Prescriptions chip. Each prescription shows its medicines, dosage and the doctor's advice.",
    icon: Pill,
  },
  {
    q: "How do I update my profile or medical information?",
    a: "Click your name in the top right corner and choose My Profile, then Edit profile to update your personal details, address, emergency contact and insurance.",
    icon: User,
  },
  {
    q: "Is my data secure?",
    a: "Yes. Your data is encrypted and stored securely, and your medical records are only accessible to you and your treating doctors.",
    icon: Shield,
  },
];

const contactWays = [
  {
    label: "Phone",
    value: "+91 80 4567 8900",
    icon: Phone,
    tone: "bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]",
  },
  {
    label: "Email",
    value: "support@klinivate.com",
    icon: Mail,
    tone: "bg-emerald-50 text-emerald-600 dark:bg-emerald-900/20",
  },
  {
    label: "Hours",
    value: "Mon-Sat, 8 AM - 8 PM",
    icon: Clock,
    tone: "bg-violet-50 text-violet-600 dark:bg-violet-900/20",
  },
];

export function PatientSupportPage() {
  const searchParams = useSearchParams();
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<number | null>(0);
  const [submitted, setSubmitted] = useState(false);
  const [requests, setRequests] = useState<PatientSupportTicket[]>([]);
  const [requestsLoading, setRequestsLoading] = useState(true);
  const [requestsError, setRequestsError] = useState<string | null>(null);
  // A portal notice links straight to its request (?ticket=<id>).
  const [openTicketId, setOpenTicketId] = useState<string | null>(
    searchParams.get("ticket"),
  );

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<PatientSupportRequestValues>({
    resolver: zodResolver(patientSupportRequestSchema),
    defaultValues: { subject: "", message: "" },
    shouldFocusError: true,
  });

  const loadRequests = useCallback(async () => {
    setRequestsLoading(true);
    setRequestsError(null);
    try {
      const page = await listPatientSupportTickets(1, 10);
      setRequests(page.data ?? []);
    } catch (error) {
      setRequestsError(
        error instanceof Error ? error.message : "Could not load your requests",
      );
    } finally {
      setRequestsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  const onSubmit = async (values: PatientSupportRequestValues) => {
    try {
      const created = await createPatientSupportTicket(values);
      setSubmitted(true);
      // "Send another" starts from a blank form.
      reset({ subject: "", message: "" });
      setOpenTicketId(created.id);
      toast.success(`Request ${created.ticketNumber} sent to Klinivate support`);
      void loadRequests();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Could not send your request";
      const field = supportFieldForError(message);
      if (field) {
        setError(field, { type: "server", message }, { shouldFocus: true });
      }
      toast.error(message);
    }
  };

  const filteredFaqs = faqs.filter(
    (f) =>
      search === "" ||
      f.q.toLowerCase().includes(search.toLowerCase()) ||
      f.a.toLowerCase().includes(search.toLowerCase()),
  );

  return (
    <div className="min-h-full bg-[#f8f9fb] dark:bg-zinc-950">
      <PortalPageBand
        eyebrow="Help & support"
        title="How can we help?"
        subtitle="Find answers to common questions, or get in touch with your clinic or Klinivate support."
        leading={
          <div className="flex h-[64px] w-[64px] items-center justify-center rounded-2xl border-[3px] border-white/40 bg-white/15">
            <HelpCircle className="h-7 w-7" />
          </div>
        }
      >
        <div className="relative mt-3 max-w-md">
          <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <Input
            placeholder="Search questions..."
            className="h-10 rounded-full border-0 bg-white pl-10 text-[0.8125rem] text-gray-900 shadow-sm"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </PortalPageBand>

      <div
        className={`${PORTAL_CONTAINER_CLASS} grid items-start gap-5 py-5 min-[940px]:grid-cols-[1fr_340px]`}
      >
        {/* FAQs */}
        <motion.section
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35 }}
          className="overflow-hidden rounded-[14px] border border-gray-200 bg-white dark:border-zinc-800 dark:bg-zinc-900"
        >
          <div className="flex items-center justify-between border-b border-gray-100 px-[18px] py-3.5 dark:border-zinc-800">
            <h2
              className="text-[0.875rem] text-gray-900 dark:text-white"
              style={{ fontWeight: 600 }}
            >
              Frequently asked questions
            </h2>
            <span className="text-[0.6875rem] text-gray-400">
              {filteredFaqs.length} of {faqs.length}
            </span>
          </div>
          {filteredFaqs.length === 0 && (
            <div className="py-12 text-center">
              <HelpCircle className="mx-auto mb-3 h-10 w-10 text-gray-200 dark:text-zinc-700" />
              <p className="text-sm text-gray-500">No matching questions found</p>
            </div>
          )}
          <div className="divide-y divide-gray-100 dark:divide-zinc-800">
            {filteredFaqs.map((faq, i) => {
              const isOpen = expanded === i;
              return (
                <div key={faq.q}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-3 px-[18px] py-3.5 text-left transition-colors hover:bg-gray-50 dark:hover:bg-zinc-800/50"
                    onClick={() => setExpanded(isOpen ? null : i)}
                  >
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--brand-primary)]/10">
                      <faq.icon className="h-4 w-4 text-[var(--brand-primary)]" />
                    </div>
                    <span
                      className="flex-1 text-sm text-gray-900 dark:text-white"
                      style={{ fontWeight: 500 }}
                    >
                      {faq.q}
                    </span>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-gray-400 transition-transform ${isOpen ? "rotate-180" : ""}`}
                    />
                  </button>
                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.25 }}
                        className="overflow-hidden"
                      >
                        <p className="pb-4 pl-[62px] pr-[18px] text-sm leading-relaxed text-gray-600 dark:text-zinc-400">
                          {faq.a}
                        </p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        </motion.section>

        <div className="space-y-5">
          {/* Message the clinic - the channel that reaches the care team */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.05, duration: 0.35 }}
          >
            <Link
              href={portalViewHref("messages", searchParams.get("tenantSlug"))}
              className="group flex items-center gap-3 rounded-[14px] border border-[#cfe7f2] bg-gradient-to-br from-[#fbfdff] to-[#eaf6fb] px-[18px] py-4 transition-shadow hover:shadow-md dark:border-[var(--brand-primary)]/20 dark:from-[#0f1a20] dark:to-[#12222b]"
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--brand-primary)] text-white">
                <MessageCircle className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <p
                  className="text-[0.875rem] text-gray-900 dark:text-white"
                  style={{ fontWeight: 600 }}
                >
                  Message your clinic
                </p>
                <p className="text-[0.75rem] text-gray-500 dark:text-zinc-400">
                  For questions about your visits, medicines or reports
                </p>
              </div>
              <ArrowRight className="h-4 w-4 text-[var(--brand-primary)] transition-transform group-hover:translate-x-0.5" />
            </Link>
          </motion.div>

          {/* Contact form */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1, duration: 0.35 }}
            className="overflow-hidden rounded-[14px] border border-gray-200 bg-white dark:border-zinc-800 dark:bg-zinc-900"
          >
            <div className="flex items-center gap-2 border-b border-gray-100 px-[18px] py-3.5 dark:border-zinc-800">
              <MessageSquare className="h-4 w-4 text-[var(--brand-primary)]" />
              <h3
                className="text-[0.875rem] text-gray-900 dark:text-white"
                style={{ fontWeight: 600 }}
              >
                Contact Klinivate support
              </h3>
            </div>
            <div className="space-y-3 p-[18px]">
              {submitted ? (
                <div className="py-4 text-center">
                  <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 dark:bg-emerald-900/20">
                    <MessageSquare className="h-5 w-5 text-emerald-600" />
                  </div>
                  <p
                    className="text-sm text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    Message sent!
                  </p>
                  <p className="mt-1 text-xs text-gray-500">
                    We&apos;ll get back to you within 24 hours. Replies appear
                    under My requests.
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    className="mt-3 rounded-full"
                    onClick={() => setSubmitted(false)}
                  >
                    Send another
                  </Button>
                </div>
              ) : (
                <form
                  className="space-y-3"
                  noValidate
                  onSubmit={handleSubmit(onSubmit)}
                >
                  <div>
                    <label htmlFor="support-subject" className="sr-only">
                      Subject (required)
                    </label>
                    <Input
                      id="support-subject"
                      placeholder="Subject *"
                      className={`h-10 rounded-lg ${errors.subject ? "border-red-400 focus-visible:ring-red-300" : ""}`}
                      aria-invalid={Boolean(errors.subject)}
                      maxLength={200}
                      {...register("subject")}
                    />
                    {errors.subject && (
                      <p className="mt-1 text-xs text-red-500">
                        {errors.subject.message}
                      </p>
                    )}
                  </div>
                  <div>
                    <label htmlFor="support-message" className="sr-only">
                      Describe your issue (required)
                    </label>
                    <Textarea
                      id="support-message"
                      placeholder="Describe your issue... *"
                      className={`min-h-[100px] resize-none rounded-lg ${errors.message ? "border-red-400 focus-visible:ring-red-300" : ""}`}
                      aria-invalid={Boolean(errors.message)}
                      maxLength={5000}
                      {...register("message")}
                    />
                    {errors.message && (
                      <p className="mt-1 text-xs text-red-500">
                        {errors.message.message}
                      </p>
                    )}
                  </div>
                  <Button
                    type="submit"
                    className="h-10 w-full rounded-full bg-[var(--brand-primary)] text-white hover:bg-[var(--brand-primary-hover)]"
                    disabled={isSubmitting}
                  >
                    {isSubmitting && (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    )}
                    Send message
                  </Button>
                </form>
              )}
            </div>
          </motion.div>

          {/* My requests - the patient's own tickets with Klinivate support */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.125, duration: 0.35 }}
            className="overflow-hidden rounded-[14px] border border-gray-200 bg-white dark:border-zinc-800 dark:bg-zinc-900"
          >
            <div className="flex items-center justify-between gap-2 border-b border-gray-100 px-[18px] py-3.5 dark:border-zinc-800">
              <div className="flex items-center gap-2">
                <Inbox className="h-4 w-4 text-[var(--brand-primary)]" />
                <h3
                  className="text-[0.875rem] text-gray-900 dark:text-white"
                  style={{ fontWeight: 600 }}
                >
                  My requests
                </h3>
              </div>
              <button
                type="button"
                title="Refresh"
                aria-label="Refresh"
                className="rounded-md p-1 text-gray-400 transition-colors hover:bg-gray-50 hover:text-gray-600 dark:hover:bg-zinc-800"
                onClick={() => void loadRequests()}
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${requestsLoading ? "animate-spin" : ""}`}
                />
              </button>
            </div>
            {requestsLoading && requests.length === 0 ? (
              <div className="flex justify-center py-8">
                <Loader2 className="h-5 w-5 animate-spin text-gray-300" />
              </div>
            ) : requestsError ? (
              <p className="px-[18px] py-6 text-center text-xs text-red-500">
                {requestsError}
              </p>
            ) : requests.length === 0 ? (
              <p className="px-[18px] py-6 text-center text-xs text-gray-500">
                You haven&apos;t contacted Klinivate support yet.
              </p>
            ) : (
              <div className="divide-y divide-gray-100 dark:divide-zinc-800">
                {requests.map((ticket) => (
                  <SupportRequestRow
                    key={ticket.id}
                    ticket={ticket}
                    isOpen={openTicketId === ticket.id}
                    onToggle={() =>
                      setOpenTicketId(
                        openTicketId === ticket.id ? null : ticket.id,
                      )
                    }
                    onChanged={() => void loadRequests()}
                  />
                ))}
              </div>
            )}
          </motion.div>

          {/* Other ways */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.15, duration: 0.35 }}
            className="overflow-hidden rounded-[14px] border border-gray-200 bg-white dark:border-zinc-800 dark:bg-zinc-900"
          >
            <div className="border-b border-gray-100 px-[18px] py-3.5 dark:border-zinc-800">
              <h3
                className="text-[0.875rem] text-gray-900 dark:text-white"
                style={{ fontWeight: 600 }}
              >
                Other ways to reach us
              </h3>
            </div>
            <div className="space-y-3 p-[18px]">
              {contactWays.map((way) => (
                <div key={way.label} className="flex items-center gap-3">
                  <div
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${way.tone}`}
                  >
                    <way.icon className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="text-xs text-gray-400">{way.label}</p>
                    <p
                      className="text-sm text-gray-900 dark:text-white"
                      style={{ fontWeight: 500 }}
                    >
                      {way.value}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </motion.div>
        </div>
      </div>
    </div>
  );
}

function formatSupportDate(value: string | null): string {
  if (!value) return "";
  return new Date(value).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** One request in "My requests"; opens in place to its thread and a reply box. */
function SupportRequestRow({
  ticket,
  isOpen,
  onToggle,
  onChanged,
}: {
  ticket: PatientSupportTicket;
  isOpen: boolean;
  onToggle: () => void;
  onChanged: () => void;
}) {
  const status = PATIENT_SUPPORT_STATUS[ticket.status];
  const [detail, setDetail] = useState<PatientSupportTicketDetail | null>(null);
  // Still fetching the thread for the first time.
  const loading = isOpen && detail === null;

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<PatientSupportReplyValues>({
    resolver: zodResolver(patientSupportReplySchema),
    defaultValues: { message: "" },
  });

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    getPatientSupportTicket(ticket.id)
      .then((data) => {
        if (!cancelled) setDetail(data);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          toast.error(
            error instanceof Error ? error.message : "Could not open request",
          );
        }
      });
    return () => {
      cancelled = true;
    };
    // Re-read when the list shows newer activity on this request.
  }, [isOpen, ticket.id, ticket.updatedAt]);

  const onReply = async (values: PatientSupportReplyValues) => {
    try {
      const updated = await replyToPatientSupportTicket(
        ticket.id,
        values.message,
      );
      setDetail(updated);
      reset({ message: "" });
      onChanged();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Could not send your reply";
      setError("message", { type: "server", message }, { shouldFocus: true });
      toast.error(message);
    }
  };

  return (
    <div>
      <button
        type="button"
        className="flex w-full items-start gap-3 px-[18px] py-3 text-left transition-colors hover:bg-gray-50 dark:hover:bg-zinc-800/50"
        onClick={onToggle}
        aria-expanded={isOpen}
      >
        <div className="min-w-0 flex-1">
          <p
            className="truncate text-sm text-gray-900 dark:text-white"
            style={{ fontWeight: 500 }}
          >
            {ticket.subject}
          </p>
          <p className="mt-0.5 text-[0.6875rem] text-gray-400">
            {ticket.ticketNumber}
            {ticket.clinicName ? ` · ${ticket.clinicName}` : ""}
            {" · "}
            {formatSupportDate(ticket.lastMessageAt ?? ticket.createdAt)}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <span
            className={`rounded-full px-2 py-0.5 text-[0.625rem] ${status.className}`}
            style={{ fontWeight: 600 }}
          >
            {status.label}
          </span>
          {ticket.awaitingPatient && (
            <span className="text-[0.625rem] text-[var(--brand-primary)]">
              Support replied
            </span>
          )}
        </div>
        <ChevronDown
          className={`mt-1 h-4 w-4 shrink-0 text-gray-400 transition-transform ${isOpen ? "rotate-180" : ""}`}
        />
      </button>
      <AnimatePresence initial={false}>
        {isOpen && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="overflow-hidden"
          >
            <div className="space-y-2 px-[18px] pb-4">
              {loading && !detail ? (
                <div className="flex justify-center py-4">
                  <Loader2 className="h-4 w-4 animate-spin text-gray-300" />
                </div>
              ) : (
                detail?.messages.map((message) => (
                  <div
                    key={message.id}
                    className={`rounded-lg px-3 py-2 text-xs leading-relaxed ${
                      message.fromSupport
                        ? "bg-[var(--brand-primary)]/5 text-gray-700 dark:text-zinc-300"
                        : "bg-gray-50 text-gray-700 dark:bg-zinc-800/60 dark:text-zinc-300"
                    }`}
                  >
                    <p
                      className="mb-0.5 text-[0.625rem] text-gray-400"
                      style={{ fontWeight: 600 }}
                    >
                      {message.authorLabel} ·{" "}
                      {formatSupportDate(message.createdAt)}
                    </p>
                    <p className="whitespace-pre-wrap break-words">
                      {message.message}
                    </p>
                  </div>
                ))
              )}
              {detail && canReplyToSupportTicket(detail.status) ? (
                <form
                  className="space-y-2 pt-1"
                  noValidate
                  onSubmit={handleSubmit(onReply)}
                >
                  <Textarea
                    placeholder="Write a reply... *"
                    aria-label="Reply (required)"
                    aria-invalid={Boolean(errors.message)}
                    className={`min-h-[64px] resize-none rounded-lg text-xs ${errors.message ? "border-red-400" : ""}`}
                    maxLength={5000}
                    {...register("message")}
                  />
                  {errors.message && (
                    <p className="text-xs text-red-500">
                      {errors.message.message}
                    </p>
                  )}
                  <Button
                    type="submit"
                    size="sm"
                    variant="outline"
                    className="rounded-full"
                    disabled={isSubmitting}
                  >
                    {isSubmitting && (
                      <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                    )}
                    Send reply
                  </Button>
                </form>
              ) : detail ? (
                <p className="pt-1 text-[0.6875rem] text-gray-400">
                  This request is closed. Send a new message above if you
                  still need help.
                </p>
              ) : null}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
