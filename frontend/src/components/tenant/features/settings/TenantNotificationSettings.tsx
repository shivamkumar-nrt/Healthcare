"use client";

/* eslint-disable react/no-unescaped-entities */
import { useEffect, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useAuth } from "@/contexts/AuthContext";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { RotateCcw,
  Check,
  Mail,
  MessageSquare,
  Smartphone,
  Bell,
  Send,
  Info,
  CalendarCheck,
  UserPlus,
  CreditCard,
  Shield,
  Building2,
  Server,
  Globe,
  KeyRound,
  TestTube,
  Users,
  BedDouble,
} from "lucide-react";
import { formatPhoneForInput } from "@/lib/phone-format";
import { NotificationChannelSection } from "@/components/shared/settings/NotificationChannelSection";
import { SmtpEmailSettingsSection } from "@/components/shared/settings/SmtpEmailSettingsSection";
import {
  buildSmtpEmailSettingsSchema,
  mapSmtpServerErrors,
  toSmtpEmailFormValues,
} from "@/components/shared/settings/smtp-email-settings";
import {
  settingsService,
  type NotificationEventId,
  type NotificationSettings,
  type NotificationWebhookDelivery,
  type UpdateNotificationSettingsDto,
} from "@/services/settings.service";
import { displayRef } from "@/lib/display-ref";

// ── Channel definitions ──
const channels = [
  { id: "email", label: "Email", icon: Mail },
  { id: "sms", label: "SMS", icon: MessageSquare },
  { id: "whatsapp", label: "WhatsApp", icon: Smartphone },
  { id: "in_app", label: "In-App", icon: Bell },
  { id: "push", label: "Push", icon: Send },
  { id: "webhook", label: "Webhook", icon: Globe },
] as const;

type ChannelId = (typeof channels)[number]["id"];

const channelEnabledSchema = z.object({
  email: z.boolean(),
  sms: z.boolean(),
  whatsapp: z.boolean(),
  in_app: z.boolean(),
  push: z.boolean(),
  webhook: z.boolean(),
});

const notificationSettingsSchema = z.object({
  channelEnabled: channelEnabledSchema,
  enforceToAllBranches: z.boolean(),
  eventMatrix: z.record(z.string(), channelEnabledSchema),
  email: buildSmtpEmailSettingsSchema({ requireServer: false }),
  sms: z.object({
    provider: z.enum(["twilio", "msg91", "textlocal"]),
    accountSid: z.string().max(255),
    authToken: z.string().max(500).optional(),
    senderNumber: z.string().max(40),
    senderId: z.string().max(20),
    dltTemplatePrefix: z.string().max(80),
  }),
  whatsapp: z.object({
    provider: z.enum(["meta"]),
    businessPhoneNumber: z.string().max(40),
    phoneNumberId: z.string().max(255),
    accessToken: z.string().max(1000).optional(),
    businessAccountId: z.string().max(255),
    webhookVerifyToken: z.string().max(500).optional(),
    webhookUrl: z.union([z.literal(""), z.string().url()]),
  }),
  inApp: z.object({
    autoDismissAfter: z.enum(["3", "5", "10", "never"]),
    sound: z.enum(["none", "default", "chime", "bell"]),
    maxVisibleNotifications: z.enum(["3", "5", "10"]),
    notificationRetention: z.enum(["7", "30", "90", "365"]),
  }),
  push: z.object({
    fcmProjectId: z.string().max(255),
    serverKey: z.string().max(1000).optional(),
    serviceAccountJson: z.string().optional(),
  }),
  webhook: z.object({
    url: z.union([z.literal(""), z.string().url()]),
    description: z.string().max(200),
    timeoutSeconds: z.number().int().min(1).max(30),
    signingSecret: z.string().max(1000).optional(),
  }),
});

type NotificationSettingsFormValues = z.infer<typeof notificationSettingsSchema>;

// ── Event categories & events ──
interface NotifEvent { id: string;
  label: string;
  description: string;
}

interface EventCategory { id: string;
  label: string;
  icon: React.ElementType;
  color: string;
  events: NotifEvent[];
}

const eventCategories: EventCategory[] = [
  { id: "appointments",
    label: "Appointments",
    icon: CalendarCheck,
    color: "bg-blue-500/10 text-blue-600 dark:text-blue-400",
    events: [
      { id: "booking_confirmation", label: "Booking Confirmation", description: "When a new appointment is booked" },
      { id: "appointment_reminder", label: "Appointment Reminder", description: "Reminder before scheduled appointment" },
      { id: "appointment_cancelled", label: "Appointment Cancelled", description: "When an appointment is cancelled" },
      { id: "appointment_rescheduled", label: "Appointment Rescheduled", description: "When an appointment time changes" },
      { id: "no_show_alert", label: "No-Show Alert", description: "When a patient doesn't show up" },
      { id: "waitlist_available", label: "Waitlist Slot Available", description: "When a slot opens for waitlisted patients" },
    ],
  },
  { id: "patients",
    label: "Patients",
    icon: UserPlus,
    color: "bg-green-500/10 text-green-600 dark:text-green-400",
    events: [
      { id: "new_patient_registered", label: "New Patient Registered", description: "When a new patient signs up" },
      { id: "patient_checkin", label: "Patient Check-in", description: "When patient checks in at reception" },
      { id: "lab_results_ready", label: "Lab Results Ready", description: "When lab reports are available" },
      { id: "prescription_ready", label: "Prescription Ready", description: "When a new prescription is issued" },
      { id: "document_repository_shared", label: "Document Shared", description: "When an EMR repository document is shared" },
      { id: "follow_up_due", label: "Follow-up Due", description: "When a follow-up appointment is due" },
      { id: "follow_up_booked", label: "Follow-up Booked", description: "When the doctor books a follow-up visit" },
    ],
  },
  { id: "payments",
    label: "Payments & Billing",
    icon: CreditCard,
    color: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
    events: [
      { id: "payment_received", label: "Payment Received", description: "When a payment is successfully processed" },
      { id: "payment_due_reminder", label: "Payment Due Reminder", description: "Reminder for pending payments" },
      { id: "invoice_generated", label: "Invoice Generated", description: "When a new invoice is created" },
      { id: "refund_processed", label: "Refund Processed", description: "When a refund is issued" },
      { id: "payment_failed", label: "Payment Failed", description: "When a payment attempt fails" },
    ],
  },
  { id: "system",
    label: "System & Security",
    icon: Shield,
    color: "bg-purple-500/10 text-purple-600 dark:text-purple-400",
    events: [
      { id: "subscription_renewal", label: "Subscription Renewal", description: "Reminder before subscription renews" },
      { id: "system_maintenance", label: "System Maintenance", description: "Scheduled downtime notifications" },
      { id: "security_alert", label: "Security Alert", description: "Suspicious login or security events" },
      { id: "staff_schedule_change", label: "Staff Schedule Change", description: "When staff schedules are modified" },
      { id: "storage_limit_warning", label: "Storage Limit Warning", description: "When storage usage is nearing limit" },
      { id: "announcement_created", label: "Announcement Created", description: "When an announcement is published" },
      { id: "announcement_updated", label: "Announcement Updated", description: "When an announcement changes" },
      { id: "announcement_deleted", label: "Announcement Deleted", description: "When an announcement is archived or removed" },
      { id: "tenant_registered", label: "Tenant Registered", description: "When a tenant registration is completed" },
    ],
  },
  { id: "operations",
    label: "Operations",
    icon: Server,
    color: "bg-cyan-500/10 text-cyan-600 dark:text-cyan-400",
    events: [
      { id: "support_ticket_created", label: "Support Ticket Created", description: "When a support ticket is created" },
      { id: "support_ticket_updated", label: "Support Ticket Updated", description: "When a support ticket changes" },
      { id: "support_ticket_message_added", label: "Support Ticket Reply", description: "When a reply is added to a ticket" },
      { id: "support_ticket_status_changed", label: "Support Ticket Status", description: "When ticket status changes" },
      { id: "subscription_invoice_paid", label: "Subscription Invoice Paid", description: "When a subscription invoice payment is received" },
      { id: "subscription_renewed", label: "Subscription Renewed", description: "When a subscription is renewed" },
      { id: "subscription_overdue", label: "Subscription Overdue", description: "When a subscription becomes overdue" },
      { id: "pharmacy_low_stock", label: "Pharmacy Low Stock", description: "When a medicine reaches low stock" },
      { id: "pharmacy_out_of_stock", label: "Pharmacy Out of Stock", description: "When a medicine is out of stock" },
      { id: "pharmacy_near_expiry", label: "Pharmacy Near Expiry", description: "When a medicine is near expiry" },
      { id: "pharmacy_expired", label: "Pharmacy Expired", description: "When a medicine expires" },
      { id: "pharmacy_invoice_sent", label: "Pharmacy Invoice Sent", description: "When a pharmacy bill is delivered to the patient" },
      { id: "pharmacy_refill_reminder", label: "Pharmacy Refill Reminder", description: "Sent to the patient a few days before their medicine runs out" },
      { id: "pharmacy_owner_digest", label: "Pharmacy Day-End Digest", description: "End-of-day sales, cash and stock summary for admins" },
      { id: "pharmacy_dues_outstanding", label: "Pharmacy Dues Outstanding", description: "Daily digest of customer dues and supplier bills falling due, and online payments that need a refund" },
      { id: "pharmacy_transfer_overdue", label: "Pharmacy Transfer Overdue", description: "Daily digest of stock transfers still in transit" },
      { id: "pharmacy_scheduled_report", label: "Pharmacy Scheduled Report", description: "Emails a saved pharmacy report as a CSV on its schedule" },
      { id: "pharmacy_order_ready", label: "Pharmacy Order Ready", description: "Tells the patient their pharmacy order is ready to collect" },
      { id: "pharmacy_batch_recall", label: "Pharmacy Batch Recall", description: "Recall notice to patients who received a recalled batch" },
      { id: "pharmacy_course_review", label: "Pharmacy Course Review", description: "Reminds the patient on a long course to book a review" },
      { id: "pharmacy_shipment_update", label: "Pharmacy Shipment Updates", description: "Courier updates to the patient: shipped, out for delivery, delivered" },
      { id: "pharmacy_rfq_sent", label: "Pharmacy Request for Quotation", description: "Purchase indent sent to a supplier for their rates (email carries the PDF)" },
    ],
  },
  { id: "ipd",
    label: "In-patient (IPD)",
    icon: BedDouble,
    color: "bg-rose-500/10 text-rose-600 dark:text-rose-400",
    events: [
      { id: "ipd_admission_confirmed", label: "Admission Confirmed", description: "Tells the patient and family the ward, bed and doctor when a patient is admitted" },
      { id: "ipd_discharge_completed", label: "Discharge Completed", description: "Sent on discharge home or transfer; never for a death or a discharge against advice" },
      { id: "ipd_bill_ready", label: "Hospital Bill Ready", description: "When an interim or final IPD bill is issued, with the total and amount due" },
    ],
  },
  { id: "team",
    label: "Team Notifications",
    icon: Users,
    color: "bg-teal-500/10 text-teal-600 dark:text-teal-400",
    events: [
      { id: "staff_appointment_booked", label: "Appointment Booked", description: "Tells the doctor or therapist when an appointment or sitting is booked with them" },
      { id: "staff_appointment_changed", label: "Appointment Changed", description: "Tells the doctor (and front desk) when an appointment is rescheduled, cancelled or marked no-show" },
      { id: "staff_patient_arrived", label: "Patient Arrived", description: "Tells the doctor or therapist when their patient checks in" },
      { id: "staff_consultation_completed", label: "Ready for Checkout", description: "Tells the front desk when a consultation or sitting is finished" },
      { id: "staff_payment_received", label: "Payment Received (Team)", description: "Tells the doctor and front desk when an online payment comes in" },
      { id: "staff_lab_order_created", label: "New Lab Order", description: "Tells the lab team when a doctor orders tests" },
      { id: "staff_lab_results_to_verify", label: "Lab Results to Verify", description: "Tells verifiers when results are entered" },
      { id: "staff_lab_report_ready", label: "Lab Report Ready (Doctor)", description: "Tells the ordering doctor when a report is ready" },
      { id: "staff_lab_report_acknowledged", label: "Lab Report Acknowledged", description: "Tells the lab when the doctor has seen the report" },
      { id: "staff_prescription_received", label: "Prescription for Pharmacy", description: "Tells the pharmacy when a prescription or refill arrives" },
      { id: "staff_prescription_dispensed", label: "Prescription Dispensed", description: "Tells the prescribing doctor when medicines are dispensed" },
      { id: "staff_procedure_assigned", label: "Procedure Assigned", description: "Tells the therapist and doctor about sittings booked, moved or cancelled" },
      { id: "staff_procedure_signoff", label: "Procedure Sign-off", description: "Tells the next person in the procedure record sign-off chain" },
      { id: "staff_plan_approval", label: "Plan Awaiting Approval", description: "Tells the Director when an advised plan needs approval" },
      { id: "staff_plan_decision", label: "Plan Decision", description: "Tells the doctor when their plan is approved or converted" },
      { id: "staff_refund_requested", label: "Refund Requested", description: "Tells refund approvers about a new refund request" },
      { id: "staff_refund_decision", label: "Refund Decision", description: "Tells whoever asked when a refund is approved or rejected" },
      { id: "staff_quotation_approval", label: "Quotation Approval", description: "Tells approvers when a quotation is waiting" },
      { id: "staff_quotation_decision", label: "Quotation Decision", description: "Tells the creator when a quotation is approved or accepted" },
      { id: "staff_leave_requested", label: "Leave Requested", description: "Tells approvers and the covering doctor about a leave request" },
      { id: "staff_leave_decision", label: "Leave Decision", description: "Tells the doctor and covering doctor when leave is approved, rejected or cancelled" },
      { id: "staff_referral_received", label: "Referral Received", description: "Tells the doctor a patient was referred to them" },
      { id: "staff_referral_updated", label: "Referral Updated", description: "Tells the other doctor when a referral is accepted, declined, cancelled or completed" },
      { id: "staff_onboarding_submitted", label: "Onboarding Submitted", description: "Tells administrators a new member has submitted onboarding" },
      { id: "staff_onboarding_decision", label: "Onboarding Approved", description: "Tells the member their onboarding is approved" },
      { id: "staff_account_changed", label: "Account Changed", description: "Tells a member when an administrator changes their password, branch or status" },
      { id: "staff_role_change", label: "Role Change Request", description: "Tells Directors about a request, and the member about the answer" },
      { id: "staff_pharmacy_requisition", label: "Pharmacy Requisition", description: "Tells approvers and requesters about requisitions and indents" },
      { id: "staff_stock_transfer", label: "Stock Transfer", description: "Tells the receiving and sending branch about transfers and dispatches" },
      { id: "staff_purchase_order", label: "Purchase Order", description: "Tells approvers and the creator about purchase orders" },
      { id: "staff_chat_message", label: "Chat Message", description: "Tells the other person about a new chat message" },
      { id: "staff_ipd_consult_requested", label: "IPD Consult Requested", description: "Tells the doctor asked by name, or the department's doctors, that a ward wants an opinion" },
      { id: "staff_ipd_consult_answered", label: "IPD Consult Answered", description: "Tells the doctor who asked when their consult is accepted, declined or answered" },
      { id: "tenant_account_changed", label: "Clinic Account Changed", description: "Tells Directors when Klinivate changes the clinic's status, plan or add-ons" },
    ],
  },
];

// ── Build default state ──
function buildDefaultState(): Record<string, Record<ChannelId, boolean>> { const state: Record<string, Record<ChannelId, boolean>> = {};
  const defaults: Record<string, Partial<Record<ChannelId, boolean>>> = { booking_confirmation: { email: true, sms: true, whatsapp: true, in_app: true, push: true },
    appointment_reminder: { email: true, sms: true, whatsapp: true, in_app: true, push: true },
    appointment_cancelled: { email: true, sms: true, whatsapp: false, in_app: true, push: true },
    appointment_rescheduled: { email: true, sms: true, whatsapp: true, in_app: true, push: false },
    no_show_alert: { email: true, sms: false, whatsapp: false, in_app: true, push: false },
    waitlist_available: { email: false, sms: true, whatsapp: true, in_app: true, push: true },
    new_patient_registered: { email: true, sms: false, whatsapp: false, in_app: true, push: false },
    patient_checkin: { email: false, sms: false, whatsapp: false, in_app: true, push: true },
    lab_results_ready: { email: true, sms: true, whatsapp: true, in_app: true, push: false },
    prescription_ready: { email: true, sms: true, whatsapp: true, in_app: true, push: false },
    document_repository_shared: { email: true, sms: false, whatsapp: true, in_app: false, push: false },
    follow_up_due: { email: true, sms: true, whatsapp: true, in_app: true, push: true },
    follow_up_booked: { email: true, sms: true, whatsapp: true, in_app: true, push: true },
    payment_received: { email: true, sms: false, whatsapp: false, in_app: true, push: false },
    payment_due_reminder: { email: true, sms: true, whatsapp: true, in_app: true, push: true },
    invoice_generated: { email: true, sms: false, whatsapp: false, in_app: true, push: false },
    refund_processed: { email: true, sms: true, whatsapp: false, in_app: true, push: false },
    payment_failed: { email: true, sms: true, whatsapp: false, in_app: true, push: true },
    subscription_renewal: { email: true, sms: false, whatsapp: false, in_app: true, push: false },
    system_maintenance: { email: true, sms: false, whatsapp: false, in_app: true, push: false },
    security_alert: { email: true, sms: true, whatsapp: false, in_app: true, push: true },
    staff_schedule_change: { email: true, sms: false, whatsapp: false, in_app: true, push: false },
    storage_limit_warning: { email: true, sms: false, whatsapp: false, in_app: true, push: false },
    announcement_created: { email: true, sms: false, whatsapp: false, in_app: true, push: false, webhook: true },
    announcement_updated: { email: true, sms: false, whatsapp: false, in_app: true, push: false, webhook: true },
    announcement_deleted: { email: false, sms: false, whatsapp: false, in_app: true, push: false, webhook: true },
    support_ticket_created: { email: true, sms: false, whatsapp: false, in_app: true, push: false, webhook: true },
    support_ticket_updated: { email: true, sms: false, whatsapp: false, in_app: true, push: false, webhook: true },
    support_ticket_message_added: { email: true, sms: false, whatsapp: false, in_app: true, push: false, webhook: true },
    support_ticket_status_changed: { email: true, sms: false, whatsapp: false, in_app: true, push: false, webhook: true },
    tenant_registered: { email: true, sms: false, whatsapp: false, in_app: true, push: false, webhook: true },
    subscription_invoice_paid: { email: true, sms: false, whatsapp: false, in_app: true, push: false, webhook: true },
    subscription_renewed: { email: true, sms: false, whatsapp: false, in_app: true, push: false, webhook: true },
    subscription_overdue: { email: true, sms: true, whatsapp: false, in_app: true, push: true, webhook: true },
    pharmacy_low_stock: { email: true, sms: false, whatsapp: false, in_app: true, push: false, webhook: true },
    pharmacy_out_of_stock: { email: true, sms: false, whatsapp: false, in_app: true, push: true, webhook: true },
    pharmacy_near_expiry: { email: true, sms: false, whatsapp: false, in_app: true, push: false, webhook: true },
    pharmacy_expired: { email: true, sms: false, whatsapp: false, in_app: true, push: true, webhook: true },
    pharmacy_invoice_sent: { email: true, sms: false, whatsapp: true, in_app: true, push: false, webhook: true },
    pharmacy_refill_reminder: { email: true, sms: false, whatsapp: true, in_app: true, push: false, webhook: true },
    pharmacy_owner_digest: { email: true, sms: false, whatsapp: false, in_app: true, push: false, webhook: true },
    pharmacy_dues_outstanding: { email: true, sms: false, whatsapp: false, in_app: true, push: false, webhook: true },
    pharmacy_transfer_overdue: { email: true, sms: false, whatsapp: false, in_app: true, push: false, webhook: true },
    pharmacy_scheduled_report: { email: true, sms: false, whatsapp: false, in_app: false, push: false, webhook: false },
    pharmacy_order_ready: { email: true, sms: false, whatsapp: false, in_app: true, push: true, webhook: true },
    pharmacy_batch_recall: { email: true, sms: true, whatsapp: true, in_app: true, push: false, webhook: true },
    pharmacy_course_review: { email: true, sms: false, whatsapp: true, in_app: true, push: false, webhook: true },
    pharmacy_shipment_update: { email: true, sms: false, whatsapp: true, in_app: true, push: false, webhook: true },
    pharmacy_rfq_sent: { email: true, sms: false, whatsapp: true, in_app: false, push: false, webhook: false },
    ipd_admission_confirmed: { email: true, sms: true, whatsapp: true, in_app: false, push: false, webhook: false },
    ipd_discharge_completed: { email: true, sms: true, whatsapp: true, in_app: false, push: false, webhook: false },
    ipd_bill_ready: { email: true, sms: false, whatsapp: true, in_app: false, push: false, webhook: false },
    staff_appointment_booked: { email: false, sms: false, whatsapp: false, in_app: true, push: false },
    staff_appointment_changed: { email: false, sms: false, whatsapp: false, in_app: true, push: false },
    staff_patient_arrived: { email: false, sms: false, whatsapp: false, in_app: true, push: false },
    staff_consultation_completed: { email: false, sms: false, whatsapp: false, in_app: true, push: false },
    staff_payment_received: { email: false, sms: false, whatsapp: false, in_app: true, push: false },
    staff_lab_order_created: { email: false, sms: false, whatsapp: false, in_app: true, push: false },
    staff_lab_results_to_verify: { email: false, sms: false, whatsapp: false, in_app: true, push: false },
    staff_lab_report_ready: { email: false, sms: false, whatsapp: false, in_app: true, push: false },
    staff_lab_report_acknowledged: { email: false, sms: false, whatsapp: false, in_app: true, push: false },
    staff_prescription_received: { email: false, sms: false, whatsapp: false, in_app: true, push: false },
    staff_prescription_dispensed: { email: false, sms: false, whatsapp: false, in_app: true, push: false },
    staff_procedure_assigned: { email: false, sms: false, whatsapp: false, in_app: true, push: false },
    staff_procedure_signoff: { email: false, sms: false, whatsapp: false, in_app: true, push: false },
    staff_plan_approval: { email: false, sms: false, whatsapp: false, in_app: true, push: false },
    staff_plan_decision: { email: false, sms: false, whatsapp: false, in_app: true, push: false },
    staff_refund_requested: { email: false, sms: false, whatsapp: false, in_app: true, push: false },
    staff_refund_decision: { email: false, sms: false, whatsapp: false, in_app: true, push: false },
    staff_quotation_approval: { email: false, sms: false, whatsapp: false, in_app: true, push: false },
    staff_quotation_decision: { email: false, sms: false, whatsapp: false, in_app: true, push: false },
    staff_leave_requested: { email: false, sms: false, whatsapp: false, in_app: true, push: false },
    staff_leave_decision: { email: false, sms: false, whatsapp: false, in_app: true, push: false },
    staff_referral_received: { email: false, sms: false, whatsapp: false, in_app: true, push: false },
    staff_referral_updated: { email: false, sms: false, whatsapp: false, in_app: true, push: false },
    staff_onboarding_submitted: { email: false, sms: false, whatsapp: false, in_app: true, push: false },
    staff_onboarding_decision: { email: true, sms: false, whatsapp: false, in_app: true, push: false },
    staff_account_changed: { email: true, sms: false, whatsapp: false, in_app: true, push: false },
    staff_role_change: { email: false, sms: false, whatsapp: false, in_app: true, push: false },
    staff_pharmacy_requisition: { email: false, sms: false, whatsapp: false, in_app: true, push: false },
    staff_stock_transfer: { email: false, sms: false, whatsapp: false, in_app: true, push: false },
    staff_purchase_order: { email: false, sms: false, whatsapp: false, in_app: true, push: false },
    staff_chat_message: { email: false, sms: false, whatsapp: false, in_app: true, push: false },
    staff_ipd_consult_requested: { email: false, sms: false, whatsapp: false, in_app: true, push: false },
    staff_ipd_consult_answered: { email: false, sms: false, whatsapp: false, in_app: true, push: false },
    tenant_account_changed: { email: false, sms: false, whatsapp: false, in_app: true, push: false },
  };

  for (const category of eventCategories) { for (const event of category.events) { const d = defaults[event.id] || {};
      state[event.id] = { email: d.email ?? false,
        sms: d.sms ?? false,
        whatsapp: d.whatsapp ?? false,
        in_app: d.in_app ?? false,
        push: d.push ?? false,
        webhook: d.webhook ?? false,
      };
    }
  }
  return state;
}

function buildDefaultFormValues(): NotificationSettingsFormValues {
  return {
    channelEnabled: { email: true, sms: true, whatsapp: true, in_app: true, push: true, webhook: false },
    enforceToAllBranches: false,
    eventMatrix: buildDefaultState(),
    email: {
      smtpHost: "",
      smtpPort: 587,
      username: "",
      password: "",
      encryption: "tls",
      fromName: "",
      fromEmail: "",
      digestFrequency: "realtime",
    },
    sms: {
      provider: "twilio",
      accountSid: "",
      authToken: "",
      senderNumber: "",
      senderId: "",
      dltTemplatePrefix: "",
    },
    whatsapp: {
      provider: "meta",
      businessPhoneNumber: "",
      phoneNumberId: "",
      accessToken: "",
      businessAccountId: "",
      webhookVerifyToken: "",
      webhookUrl: "",
    },
    inApp: {
      autoDismissAfter: "5",
      sound: "default",
      maxVisibleNotifications: "5",
      notificationRetention: "30",
    },
    push: {
      fcmProjectId: "",
      serverKey: "",
      serviceAccountJson: "",
    },
    webhook: {
      url: "",
      description: "",
      timeoutSeconds: 5,
      signingSecret: "",
    },
  };
}

function toFormValues(settings: NotificationSettings): NotificationSettingsFormValues {
  const defaultValues = buildDefaultFormValues();
  const mergedEventMatrix = { ...defaultValues.eventMatrix };
  for (const eventId of Object.keys(mergedEventMatrix) as NotificationEventId[]) {
    mergedEventMatrix[eventId] = {
      ...mergedEventMatrix[eventId],
      ...(settings.eventMatrix[eventId] ?? {}),
    };
  }

  return {
    ...defaultValues,
    channelEnabled: { ...defaultValues.channelEnabled, ...settings.channelEnabled },
    enforceToAllBranches: settings.enforceToAllBranches,
    eventMatrix: mergedEventMatrix,
    email: toSmtpEmailFormValues(settings.email),
    sms: { ...settings.sms, authToken: "" },
    whatsapp: {
      ...settings.whatsapp,
      accessToken: "",
      webhookVerifyToken: "",
    },
    inApp: settings.inApp,
    push: { ...settings.push, serverKey: "", serviceAccountJson: "" },
    webhook: { ...settings.webhook, signingSecret: "" },
  };
}

// ── Folder-style tab classes ──
const tabFirst =
  "rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 data-[state=active]:first:border-l-0 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none whitespace-nowrap";
const tabMid =
  "rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none -ml-[1px] whitespace-nowrap";

export function TenantNotificationSettings() { const { activeTab,
    isHeaderPinned,
    setIsHeaderPinned } = useTenantDashboardContext();
  // Save, test sends and webhook retries all need the notifications update
  // permission; without it the page is read-only and those buttons are hidden.
  const { can } = useAuth();
  const canUpdateSettings = can("settings.notifications", "update");

  const [savedSettings, setSavedSettings] = useState<NotificationSettings | null>(null);
  const [webhookDeliveries, setWebhookDeliveries] = useState<NotificationWebhookDelivery[]>([]);
  const [innerTab, setInnerTab] = useState("channels");

  const form = useForm<NotificationSettingsFormValues>({
    resolver: zodResolver(notificationSettingsSchema),
    defaultValues: buildDefaultFormValues(),
  });
  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    setError,
  } = form;

  const matrix = watch("eventMatrix");
  const channelEnabled = watch("channelEnabled");
  const enforceToAllBranches = watch("enforceToAllBranches");
  const smsProvider = watch("sms.provider");
  const whatsappProvider = watch("whatsapp.provider");
  const whatsappWebhookUrl = watch("whatsapp.webhookUrl");
  const inAppAutoDismissAfter = watch("inApp.autoDismissAfter");
  const inAppSound = watch("inApp.sound");
  const inAppMaxVisibleNotifications = watch("inApp.maxVisibleNotifications");
  const inAppNotificationRetention = watch("inApp.notificationRetention");
  const webhookUrl = watch("webhook.url");

  useEffect(() => {
    let active = true;
    const loadSettings = async () => {
      try {
        const data = await settingsService.getNotificationSettings();
        if (!active) return;
        setSavedSettings(data);
        reset(toFormValues(data));
        const deliveries = await settingsService.getNotificationWebhookDeliveries();
        if (!active) return;
        setWebhookDeliveries(deliveries);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Failed to load notification settings");
      }
    };
    void loadSettings();
    return () => {
      active = false;
    };
  }, [reset]);

  const toggleChannelEnabled = (ch: string) =>
    setValue("channelEnabled", { ...channelEnabled, [ch]: !channelEnabled[ch as ChannelId] }, { shouldDirty: true });

  // ── Matrix helpers ──
  const toggleCell = (eventId: string, channelId: ChannelId) => { setValue("eventMatrix", { ...matrix,
      [eventId]: { ...matrix[eventId],
        [channelId]: !matrix[eventId][channelId],
      },
    }, { shouldDirty: true });
  };

  const toggleEntireChannel = (channelId: ChannelId) => { const allEvents = eventCategories.flatMap((c) => c.events);
    const allEnabled = allEvents.every((e) => matrix[e.id]?.[channelId]);
    const next = { ...matrix };
      for (const event of allEvents) { next[event.id] = { ...next[event.id], [channelId]: !allEnabled };
      }
    setValue("eventMatrix", next, { shouldDirty: true });
  };

  const toggleEntireEvent = (eventId: string) => { const allEnabled = channels.every((c) => matrix[eventId]?.[c.id]);
    setValue("eventMatrix", { ...matrix,
      [eventId]: { email: !allEnabled,
        sms: !allEnabled,
        whatsapp: !allEnabled,
        in_app: !allEnabled,
        push: !allEnabled,
        webhook: !allEnabled,
      },
    }, { shouldDirty: true });
  };

  const toggleEntireCategory = (categoryId: string) => { const category = eventCategories.find((c) => c.id === categoryId);
    if (!category) return;
    const allEnabled = category.events.every((e) =>
      channels.every((c) => matrix[e.id]?.[c.id])
    );
    const next = { ...matrix };
      for (const event of category.events) { next[event.id] = { email: !allEnabled,
          sms: !allEnabled,
          whatsapp: !allEnabled,
          in_app: !allEnabled,
          push: !allEnabled,
          webhook: !allEnabled,
        };
      }
    setValue("eventMatrix", next, { shouldDirty: true });
  };

  const getChannelHeaderState = (channelId: ChannelId): boolean | "indeterminate" => { const allEvents = eventCategories.flatMap((c) => c.events);
    const enabledCount = allEvents.filter((e) => matrix[e.id]?.[channelId]).length;
    if (enabledCount === 0) return false;
    if (enabledCount === allEvents.length) return true;
    return "indeterminate";
  };

  const getCategoryChannelState = (categoryId: string, channelId: ChannelId): boolean | "indeterminate" => { const category = eventCategories.find((c) => c.id === categoryId);
    if (!category) return false;
    const enabledCount = category.events.filter((e) => matrix[e.id]?.[channelId]).length;
    if (enabledCount === 0) return false;
    if (enabledCount === category.events.length) return true;
    return "indeterminate";
  };

  const toggleCategoryChannel = (categoryId: string, channelId: ChannelId) => { const category = eventCategories.find((c) => c.id === categoryId);
    if (!category) return;
    const allEnabled = category.events.every((e) => matrix[e.id]?.[channelId]);
    const next = { ...matrix };
      for (const event of category.events) { next[event.id] = { ...next[event.id], [channelId]: !allEnabled };
      }
    setValue("eventMatrix", next, { shouldDirty: true });
  };

  const getEventEnabledCount = (eventId: string) => { return channels.filter((c) => matrix[eventId]?.[c.id]).length;
  };

  const getMasterState = (): boolean | "indeterminate" => { const allEvents = eventCategories.flatMap((c) => c.events);
    const totalCells = allEvents.length * channels.length;
    const enabledCount = allEvents.reduce(
      (sum, e) => sum + channels.filter((c) => matrix[e.id]?.[c.id]).length,
      0
    );
    if (enabledCount === 0) return false;
    if (enabledCount === totalCells) return true;
    return "indeterminate";
  };

  const toggleAll = () => { const allEvents = eventCategories.flatMap((c) => c.events);
    const allEnabled = allEvents.every((e) =>
      channels.every((c) => matrix[e.id]?.[c.id])
    );
    const next = { ...matrix };
      for (const event of allEvents) { next[event.id] = { email: !allEnabled,
          sms: !allEnabled,
          whatsapp: !allEnabled,
          in_app: !allEnabled,
          push: !allEnabled,
          webhook: !allEnabled,
        };
      }
    setValue("eventMatrix", next, { shouldDirty: true });
  };

  const handleReset = () => { reset(savedSettings ? toFormValues(savedSettings) : buildDefaultFormValues());
    toast.info("Settings reverted to last saved state");
  };

  const handleSave = handleSubmit(async (values) => {
    try {
      const updated = await settingsService.updateNotificationSettings(values as UpdateNotificationSettingsDto);
      setSavedSettings(updated);
      reset(toFormValues(updated));
      toast.success("Notification settings saved");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to save notification settings";
      const { fieldErrors } = mapSmtpServerErrors(message);
      for (const fieldError of fieldErrors) {
        setError(`email.${fieldError.field}`, { type: "server", message: fieldError.message });
      }
      setError("root", { type: "server", message });
      toast.error(message);
    }
  }, () => {
    toast.error("Please fix the highlighted fields");
  });

  const handleSendTest = async (channel: "email" | "sms" | "whatsapp" | "push") => {
    try {
      await settingsService.sendNotificationTest(channel);
      toast.success("Test notification sent");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to send test notification");
    }
  };

  const handleSendWebhookTest = async () => {
    try {
      await settingsService.sendNotificationTest("webhook");
      const deliveries = await settingsService.getNotificationWebhookDeliveries();
      setWebhookDeliveries(deliveries);
      toast.success("Test webhook queued");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to queue test webhook");
    }
  };

  const handleRetryWebhook = async (id: string) => {
    try {
      await settingsService.retryNotificationWebhookDelivery(id);
      const deliveries = await settingsService.getNotificationWebhookDeliveries();
      setWebhookDeliveries(deliveries);
      toast.success("Webhook delivery queued for retry");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to retry webhook delivery");
    }
  };

  return (
    <>
      <PageHeader
        title={activeTab?.label || "Notifications"}
        breadcrumbs={[
          { label: "Settings", onClick: () => undefined },
          { label: activeTab?.label || "Notifications" },
        ]}
        actions={[
          ...(canUpdateSettings
            ? [
                { label: "Reset", icon: RotateCcw, onClick: handleReset, variant: "outline" as const },
                { label: "Save Changes", icon: Check, onClick: handleSave, variant: "primary" as const },
              ]
            : []),
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden">
          <Tabs value={innerTab} onValueChange={setInnerTab}>
            <TabsList className="w-full justify-start rounded-none bg-transparent p-0 h-auto overflow-x-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
              <TabsTrigger value="channels" className={tabFirst}>
                <span className="flex items-center gap-2">
                  <Server className="w-3.5 h-3.5" />
                  Channels
                </span>
              </TabsTrigger>
              <TabsTrigger value="events" className={tabMid}>
                <span className="flex items-center gap-2">
                  <Bell className="w-3.5 h-3.5" />
                  Events
                </span>
              </TabsTrigger>
            </TabsList>

            {/* ═══════════════════════════════════════════════════════════ */}
            {/* TAB 1: Channels Configuration                              */}
            {/* ═══════════════════════════════════════════════════════════ */}
            <TabsContent value="channels" className="mt-0">
              <div className="divide-y divide-gray-200 dark:divide-zinc-800">
                {/* ── Email / SMTP ── */}
                <SmtpEmailSettingsSection
                  form={form}
                  enabled={channelEnabled.email}
                  onToggle={() => toggleChannelEnabled("email")}
                  connected={true}
                  onSendTest={
                    canUpdateSettings
                      ? () => void handleSendTest("email")
                      : undefined
                  }
                  isFirst
                />

                {/* ── SMS ── */}
                <NotificationChannelSection
                  icon={MessageSquare}
                  iconColor="bg-green-500/10 text-green-600 dark:text-green-400"
                  title="SMS"
                  description="Configure SMS gateway for sending text message notifications"
                  enabled={channelEnabled.sms}
                  onToggle={() => toggleChannelEnabled("sms")}
                  connected={true}
                >
                  {(showSecrets: boolean) => (
                    <div className="space-y-4">
                      <div className="grid md:grid-cols-2 gap-4">
                        <div>
                          <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">SMS Provider</Label>
                          <Select value={smsProvider} onValueChange={(value) => setValue("sms.provider", value as NotificationSettingsFormValues["sms"]["provider"], { shouldDirty: true })}>
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="twilio">Twilio</SelectItem>
                              <SelectItem value="msg91">MSG91</SelectItem>
                              <SelectItem value="textlocal">Textlocal</SelectItem>
                              <SelectItem value="gupshup">Gupshup</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div>
                          <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">Account SID</Label>
                          <Input
                            type={showSecrets ? "text" : "password"}
                            {...register("sms.accountSid")}
                            placeholder="Your Account SID"
                          />
                        </div>
                        <div>
                          <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">Auth Token</Label>
                          <Input
                            type={showSecrets ? "text" : "password"}
                            {...register("sms.authToken")}
                            placeholder="Your Auth Token"
                          />
                        </div>
                        <div>
                          <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">Sender Number</Label>
                          <Input
                            type="tel"
                            inputMode="tel"
                            autoComplete="tel"
                            {...register("sms.senderNumber")}
                            placeholder="+91 XXXXX XXXXX"
                            onChange={(event) => {
                              const formatted = formatPhoneForInput(
                                event.target.value,
                                "INR",
                              );
                              event.target.value = formatted;
                              setValue("sms.senderNumber", formatted, { shouldDirty: true });
                            }}
                          />
                        </div>
                        <div>
                          <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">Sender ID</Label>
                          <Input {...register("sms.senderId")} placeholder="6-char Sender ID" />
                        </div>
                        <div>
                          <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">DLT Template Prefix</Label>
                          <Input {...register("sms.dltTemplatePrefix")} placeholder="DLT Entity ID" />
                        </div>
                      </div>
                      <div className="flex items-center gap-2 pt-1">
                        {canUpdateSettings && (
                        <button type="button" onClick={() => void handleSendTest("sms")} className="inline-flex items-center gap-1.5 text-xs text-[var(--brand-primary)] hover:underline">
                          <TestTube className="w-3.5 h-3.5" />
                          Send Test SMS
                        </button>
                        )}
                      </div>
                    </div>
                  )}
                </NotificationChannelSection>

                {/* ── WhatsApp ── */}
                <NotificationChannelSection
                  icon={Smartphone}
                  iconColor="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                  title="WhatsApp Business"
                  description="Configure WhatsApp Business API for messaging notifications"
                  enabled={channelEnabled.whatsapp}
                  onToggle={() => toggleChannelEnabled("whatsapp")}
                  connected={true}
                >
                  {(showSecrets: boolean) => (
                    <div className="space-y-4">
                      <div className="grid md:grid-cols-2 gap-4">
                        <div>
                          <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">API Provider</Label>
                          <Select value={whatsappProvider} onValueChange={(value) => setValue("whatsapp.provider", value as NotificationSettingsFormValues["whatsapp"]["provider"], { shouldDirty: true })}>
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="meta">Meta (Official)</SelectItem>
                              <SelectItem value="twilio_wa">Twilio for WhatsApp</SelectItem>
                              <SelectItem value="gupshup_wa">Gupshup</SelectItem>
                              <SelectItem value="wati">WATI</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div>
                          <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">Business Phone Number</Label>
                          <Input
                            type="tel"
                            inputMode="tel"
                            autoComplete="tel"
                            {...register("whatsapp.businessPhoneNumber")}
                            placeholder="+91 XXXXX XXXXX"
                            onChange={(event) => {
                              const formatted = formatPhoneForInput(
                                event.target.value,
                                "INR",
                              );
                              event.target.value = formatted;
                              setValue("whatsapp.businessPhoneNumber", formatted, { shouldDirty: true });
                            }}
                          />
                        </div>
                        <div>
                          <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">Phone Number ID</Label>
                          <Input
                            type={showSecrets ? "text" : "password"}
                            {...register("whatsapp.phoneNumberId")}
                            placeholder="Phone Number ID"
                          />
                        </div>
                        <div>
                          <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">Access Token</Label>
                          <Input
                            type={showSecrets ? "text" : "password"}
                            {...register("whatsapp.accessToken")}
                            placeholder="Permanent Access Token"
                          />
                        </div>
                        <div>
                          <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">Business Account ID</Label>
                          <Input
                            type={showSecrets ? "text" : "password"}
                            {...register("whatsapp.businessAccountId")}
                            placeholder="WABA ID"
                          />
                        </div>
                        <div>
                          <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">Webhook Verify Token</Label>
                          <Input
                            type={showSecrets ? "text" : "password"}
                            {...register("whatsapp.webhookVerifyToken")}
                            placeholder="Webhook verify token"
                          />
                        </div>
                      </div>
                      <div className="p-3 bg-gray-50 dark:bg-zinc-900/50 rounded-md border border-gray-200 dark:border-zinc-800">
                        <div className="flex items-center gap-2 mb-1.5">
                          <Globe className="w-3.5 h-3.5 text-gray-500 dark:text-zinc-400" />
                          <span className="text-xs text-gray-700 dark:text-zinc-300">Webhook URL</span>
                        </div>
                        <code className="text-[0.6875rem] text-gray-600 dark:text-zinc-400 bg-gray-100 dark:bg-zinc-800 px-2 py-1 rounded block break-all">
                          {whatsappWebhookUrl || "https://api.sunshineclinic.com/webhooks/whatsapp"}
                        </code>
                      </div>
                      <div className="flex items-center gap-2 pt-1">
                        {canUpdateSettings && (
                        <button type="button" onClick={() => void handleSendTest("whatsapp")} className="inline-flex items-center gap-1.5 text-xs text-[var(--brand-primary)] hover:underline">
                          <TestTube className="w-3.5 h-3.5" />
                          Send Test Message
                        </button>
                        )}
                      </div>
                    </div>
                  )}
                </NotificationChannelSection>

                {/* ── In-App ── */}
                <NotificationChannelSection
                  icon={Bell}
                  iconColor="bg-orange-500/10 text-orange-600 dark:text-orange-400"
                  title="In-App Notifications"
                  description="Browser-based notifications displayed within the application"
                  enabled={channelEnabled.in_app}
                  onToggle={() => toggleChannelEnabled("in_app")}
                  connected={undefined}
                >
                  {() => (
                    <div className="grid md:grid-cols-2 gap-4">
                      <div>
                        <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">Auto-dismiss After</Label>
                        <Select value={inAppAutoDismissAfter} onValueChange={(value) => setValue("inApp.autoDismissAfter", value as NotificationSettingsFormValues["inApp"]["autoDismissAfter"], { shouldDirty: true })}>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="3">3 seconds</SelectItem>
                            <SelectItem value="5">5 seconds</SelectItem>
                            <SelectItem value="10">10 seconds</SelectItem>
                            <SelectItem value="never">Never (manual dismiss)</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div>
                        <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">Sound</Label>
                        <Select value={inAppSound} onValueChange={(value) => setValue("inApp.sound", value as NotificationSettingsFormValues["inApp"]["sound"], { shouldDirty: true })}>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="none">None</SelectItem>
                            <SelectItem value="default">Default</SelectItem>
                            <SelectItem value="chime">Chime</SelectItem>
                            <SelectItem value="bell">Bell</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div>
                        <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">Max Visible Notifications</Label>
                        <Select value={inAppMaxVisibleNotifications} onValueChange={(value) => setValue("inApp.maxVisibleNotifications", value as NotificationSettingsFormValues["inApp"]["maxVisibleNotifications"], { shouldDirty: true })}>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="3">3</SelectItem>
                            <SelectItem value="5">5</SelectItem>
                            <SelectItem value="10">10</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div>
                        <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">Notification Retention</Label>
                        <Select value={inAppNotificationRetention} onValueChange={(value) => setValue("inApp.notificationRetention", value as NotificationSettingsFormValues["inApp"]["notificationRetention"], { shouldDirty: true })}>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="7">7 days</SelectItem>
                            <SelectItem value="30">30 days</SelectItem>
                            <SelectItem value="90">90 days</SelectItem>
                            <SelectItem value="365">1 year</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                  )}
                </NotificationChannelSection>

                {/* ── Push ── */}
                <NotificationChannelSection
                  icon={Send}
                  iconColor="bg-purple-500/10 text-purple-600 dark:text-purple-400"
                  title="Push Notifications"
                  description="Configure Firebase Cloud Messaging (FCM) for push notifications"
                  enabled={channelEnabled.push}
                  onToggle={() => toggleChannelEnabled("push")}
                  connected={false}
                >
                  {(showSecrets: boolean) => (
                    <div className="space-y-4">
                      <div className="grid md:grid-cols-2 gap-4">
                        <div>
                          <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">FCM Project ID</Label>
                          <Input {...register("push.fcmProjectId")} placeholder="Firebase Project ID" />
                        </div>
                        <div>
                          <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">Server Key</Label>
                          <Input
                            type={showSecrets ? "text" : "password"}
                            {...register("push.serverKey")}
                            placeholder="FCM Server Key"
                          />
                        </div>
                        <div className="md:col-span-2">
                          <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                            <div className="flex items-center gap-1.5">
                              <KeyRound className="w-3.5 h-3.5" />
                              Service Account JSON
                            </div>
                          </Label>
                          <textarea
                            className="w-full min-h-[80px] rounded-md border border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3 py-2 text-xs text-gray-900 dark:text-white placeholder:text-gray-400 dark:placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]/30 focus:border-[var(--brand-primary)] resize-none"
                            placeholder='{"type": "service_account", ...}'
                            {...register("push.serviceAccountJson")}
                            readOnly={!showSecrets}
                          />
                        </div>
                      </div>
                      <div className="flex items-center gap-2 pt-1">
                        {canUpdateSettings && (
                        <button type="button" onClick={() => void handleSendTest("push")} className="inline-flex items-center gap-1.5 text-xs text-[var(--brand-primary)] hover:underline">
                          <TestTube className="w-3.5 h-3.5" />
                          Send Test Push
                        </button>
                        )}
                      </div>
                    </div>
                  )}
                </NotificationChannelSection>

                {/* Webhook */}
                <NotificationChannelSection
                  icon={Globe}
                  iconColor="bg-cyan-500/10 text-cyan-600 dark:text-cyan-400"
                  title="Webhook"
                  description="Send metadata-only event payloads to a third-party endpoint"
                  enabled={channelEnabled.webhook}
                  onToggle={() => toggleChannelEnabled("webhook")}
                  connected={Boolean(webhookUrl && savedSettings?.webhookSigningSecretConfigured)}
                  isLast
                >
                  {(showSecrets: boolean) => (
                    <div className="space-y-4">
                      <div className="grid md:grid-cols-2 gap-4">
                        <div>
                          <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">Endpoint URL</Label>
                          <Input {...register("webhook.url")} placeholder="https://example.com/klinivate/webhook" />
                        </div>
                        <div>
                          <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">Signing Secret</Label>
                          <Input
                            type={showSecrets ? "text" : "password"}
                            {...register("webhook.signingSecret")}
                            placeholder={savedSettings?.webhookSigningSecretConfigured ? "Configured" : "Webhook signing secret"}
                          />
                        </div>
                        <div>
                          <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">Description</Label>
                          <Input {...register("webhook.description")} placeholder="CRM or automation workflow" />
                        </div>
                        <div>
                          <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">Timeout Seconds</Label>
                          <Input
                            type="number"
                            min={1}
                            max={30}
                            {...register("webhook.timeoutSeconds", { valueAsNumber: true })}
                          />
                        </div>
                      </div>

                      <div className="flex items-center gap-2 pt-1">
                        {canUpdateSettings && (
                        <button type="button" onClick={() => void handleSendWebhookTest()} className="inline-flex items-center gap-1.5 text-xs text-[var(--brand-primary)] hover:underline">
                          <TestTube className="w-3.5 h-3.5" />
                          Send Test Webhook
                        </button>
                        )}
                      </div>

                      <div className="border border-gray-200 dark:border-zinc-800 rounded-md overflow-hidden">
                        <div className="px-3 py-2 bg-gray-50 dark:bg-zinc-900/60 border-b border-gray-200 dark:border-zinc-800">
                          <span className="text-xs font-medium text-gray-700 dark:text-zinc-300">Recent Deliveries</span>
                        </div>
                        <div className="divide-y divide-gray-100 dark:divide-zinc-800">
                          {webhookDeliveries.length === 0 ? (
                            <div className="px-3 py-3 text-xs text-gray-500 dark:text-zinc-500">
                              No webhook deliveries yet.
                            </div>
                          ) : (
                            webhookDeliveries.slice(0, 5).map((delivery) => (
                              <div key={delivery.id} className="px-3 py-2 flex flex-col md:flex-row md:items-center md:justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2">
                                    <Badge variant="secondary" className="text-[0.625rem] px-1.5 py-0">
                                      {delivery.status}
                                    </Badge>
                                    <span className="text-xs text-gray-900 dark:text-white truncate">
                                      {displayRef(delivery.eventId)}
                                    </span>
                                  </div>
                                  <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500 mt-0.5">
                                    Attempts {delivery.attemptCount}/{delivery.maxAttempts}
                                    {delivery.responseStatus ? ` - HTTP ${delivery.responseStatus}` : ""}
                                  </p>
                                </div>
                                {canUpdateSettings && delivery.status === "failed" && (
                                  <button type="button" onClick={() => void handleRetryWebhook(delivery.id)} className="inline-flex items-center gap-1.5 text-xs text-[var(--brand-primary)] hover:underline md:self-center">
                                    <RotateCcw className="w-3.5 h-3.5" />
                                    Retry
                                  </button>
                                )}
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </NotificationChannelSection>
              </div>
            </TabsContent>

            {/* ═══════════════════════════════════════════════════════════ */}
            {/* TAB 2: Event × Channel Matrix                              */}
            {/* ═══════════════════════════════════════════════════════════ */}
            <TabsContent value="events" className="mt-0">
              {/* Info bar */}
              <div className="px-4 md:px-6 py-3 border-b border-gray-200 dark:border-zinc-800 flex items-start gap-3 bg-blue-50/50 dark:bg-blue-950/20">
                <Info className="w-4 h-4 mt-0.5 flex-shrink-0 text-blue-600 dark:text-blue-400" />
                <p className="text-xs text-blue-800 dark:text-blue-300 leading-relaxed">
                  Choose which events trigger notifications on each channel. Click a channel header checkbox to toggle all events for that channel, or click a category row to toggle all events within that category.
                </p>
              </div>

              {/* Enforce to all branches */}
              <div className="px-4 md:px-6 py-3.5 border-b border-gray-200 dark:border-zinc-800 bg-gray-50/50 dark:bg-zinc-900/30">
                <label className="flex items-start gap-3 cursor-pointer">
                  <Checkbox
                    checked={enforceToAllBranches}
                    onCheckedChange={(checked) => setValue("enforceToAllBranches", !!checked, { shouldDirty: true })}
                    className="mt-0.5"
                  />
                  <div className="flex-1">
                    <div className="flex items-center gap-2">
                      <Building2 className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                      <span className="text-sm text-gray-900 dark:text-white">
                        Enforce this setting to all branches
                      </span>
                    </div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mt-0.5 ml-5.5">
                      When enabled, all branch locations will inherit these notification preferences and won't be able to override them individually.
                    </p>
                  </div>
                </label>
              </div>

              {/* Matrix Table */}
              <div className="overflow-x-auto">
                <table className="w-full">
                  {/* Sticky Column Headers */}
                  <thead>
                    <tr className="border-b border-gray-200 dark:border-zinc-800 bg-gray-50/50 dark:bg-zinc-900/50">
                      <th className="text-left px-4 md:px-6 py-3 text-xs font-medium text-gray-500 dark:text-zinc-500 uppercase tracking-wider min-w-[280px]">
                        Event
                      </th>
                      {channels.map((channel) => { const Icon = channel.icon;
                        const state = getChannelHeaderState(channel.id);
                        return (
                          <th key={channel.id} className="px-3 py-3 text-center min-w-[80px]">
                            <div className="flex flex-col items-center gap-2">
                              <div className="flex items-center gap-1.5">
                                <Icon className="w-3.5 h-3.5 text-gray-500 dark:text-zinc-400" />
                                <span className="text-xs font-medium text-gray-700 dark:text-zinc-300">
                                  {channel.label}
                                </span>
                              </div>
                              <Checkbox
                                checked={state}
                                onCheckedChange={() => toggleEntireChannel(channel.id)}
                              />
                            </div>
                          </th>
                        );
                      })}
                      <th className="px-3 py-3 text-center min-w-[60px]">
                        <div className="flex flex-col items-center gap-2">
                          <span className="text-xs font-medium text-gray-500 dark:text-zinc-500 uppercase tracking-wider">
                            All
                          </span>
                          <Checkbox
                            checked={getMasterState()}
                            onCheckedChange={() => toggleAll()}
                          />
                        </div>
                      </th>
                    </tr>
                  </thead>
                  {eventCategories.map((category, catIdx) => { const CatIcon = category.icon;
                    const allCatEnabled = category.events.every((e) =>
                      channels.every((c) => matrix[e.id]?.[c.id])
                    );
                    const someCatEnabled = category.events.some((e) =>
                      channels.some((c) => matrix[e.id]?.[c.id])
                    );

                    return (
                      <tbody key={category.id}>
                        {/* Category Header Row */}
                        <tr
                          className={`bg-gray-50 dark:bg-zinc-900/80 ${catIdx > 0 ? "border-t border-gray-200 dark:border-zinc-800" : ""}`}
                        >
                          <td className="px-4 md:px-6 py-2.5">
                            <div className="flex items-center gap-2.5">
                              <div className={`w-6 h-6 rounded flex items-center justify-center flex-shrink-0 ${category.color}`}>
                                <CatIcon className="w-3.5 h-3.5" />
                              </div>
                              <span className="text-xs font-semibold text-gray-900 dark:text-white uppercase tracking-wider">
                                {category.label}
                              </span>
                              <Badge variant="secondary" className="text-[0.625rem] px-1.5 py-0">
                                {category.events.length}
                              </Badge>
                            </div>
                          </td>
                          {channels.map((channel) => { const state = getCategoryChannelState(category.id, channel.id);
                            return (
                              <td key={channel.id} className="px-3 py-2.5 text-center">
                                <div className="flex justify-center">
                                  <Checkbox
                                    checked={state}
                                    onCheckedChange={() => toggleCategoryChannel(category.id, channel.id)}
                                  />
                                </div>
                              </td>
                            );
                          })}
                          <td className="px-3 py-2.5 text-center">
                            <div className="flex justify-center">
                              <Checkbox
                                checked={allCatEnabled ? true : someCatEnabled ? "indeterminate" : false}
                                onCheckedChange={() => toggleEntireCategory(category.id)}
                              />
                            </div>
                          </td>
                        </tr>

                        {/* Event Rows */}
                        {category.events.map((event, evtIdx) => { const enabledCount = getEventEnabledCount(event.id);
                          const allEnabled = enabledCount === channels.length;
                          const someEnabled = enabledCount > 0;

                          return (
                            <tr
                              key={event.id}
                              className={`border-t border-gray-100 dark:border-zinc-800/50 hover:bg-gray-50/50 dark:hover:bg-zinc-900/30 transition-colors ${evtIdx === category.events.length - 1 ? "border-b border-gray-200 dark:border-zinc-800" : ""}`}
                            >
                              <td className="px-4 md:px-6 py-2">
                                <div className="pl-8">
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-xs text-gray-900 dark:text-white">
                                      {event.label}
                                    </span>
                                    <Badge
                                      variant="secondary"
                                      className={`text-[0.5625rem] px-1 py-0 ${ enabledCount === 0
                                          ? "bg-gray-100 dark:bg-zinc-800 text-gray-400 dark:text-zinc-600"
                                          : enabledCount === channels.length
                                            ? "bg-green-500/10 text-green-600 dark:text-green-400"
                                            : "bg-amber-500/10 text-amber-600 dark:text-amber-400"
                                      }`}
                                    >
                                      {enabledCount}/{channels.length}
                                    </Badge>
                                  </div>
                                  <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500 mt-0">
                                    {event.description}
                                  </p>
                                </div>
                              </td>
                              {channels.map((channel) => (
                                <td key={channel.id} className="px-3 py-3 text-center">
                                  <div className="flex justify-center">
                                    <Checkbox
                                      checked={matrix[event.id]?.[channel.id] ?? false}
                                      onCheckedChange={() => toggleCell(event.id, channel.id)}
                                    />
                                  </div>
                                </td>
                              ))}
                              <td className="px-3 py-3 text-center">
                                <div className="flex justify-center">
                                  <Checkbox
                                    checked={allEnabled ? true : someEnabled ? "indeterminate" : false}
                                    onCheckedChange={() => toggleEntireEvent(event.id)}
                                  />
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    );
                  })}
                </table>
              </div>
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </>
  );
}






