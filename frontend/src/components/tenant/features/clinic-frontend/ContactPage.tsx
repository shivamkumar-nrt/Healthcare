"use client";

// @ts-nocheck
import { useRouter } from "next/navigation";
import {
  Phone,
  Mail,
  MapPin,
  Clock,
  Calendar,
  Send,
  MessageSquare,
  ArrowRight,
  CheckCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { useClinicPublic } from "@/components/tenant/features/clinic-frontend/clinic-public-context";
import { submitPublicContactEnquiry } from "@/services/clinic-public.service";

const contactEnquirySchema = z.object({
  name: z.string().trim().min(1, "Full name is required").max(160),
  email: z.string().trim().email("Enter a valid email").max(320),
  phone: z.string().trim().max(40).optional(),
  subject: z.string().trim().min(1, "Subject is required").max(200),
  message: z.string().trim().min(1, "Message is required").max(2000),
});

type ContactEnquiryFormValues = z.infer<typeof contactEnquirySchema>;

const clinicInfoFallback = {
  name: "Klinivate Healthcare",
  phone: "+91 80 4567 8900",
  emergencyPhone: "+91 80 4567 8911",
  email: "info@klinivate.com",
  appointmentEmail: "appointments@klinivate.com",
  address: "123, 5th Main Road, Koramangala, Bangalore - 560034",
  hours: "Mon - Sat: 8:00 AM - 8:00 PM",
  sundayHours: "Sun: 9:00 AM - 1:00 PM (Emergency Only)",
};

const branches = [
  {
    name: "Main Branch - Koramangala",
    address: "123, 5th Main Road, Koramangala, Bangalore - 560034",
    phone: "+91 80 4567 8900",
    hours: "Mon - Sat: 8:00 AM - 8:00 PM",
    mapUrl:
      "https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d3888.5!2d77.6!3d12.93!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x0%3A0x0!2zMTLCsDU1JzQ4LjAiTiA3N8KwMzYnMDAuMCJF!5e0!3m2!1sen!2sin!4v1234567890",
  },
  {
    name: "Branch 2 - Indiranagar",
    address: "45, 12th Cross, Indiranagar, Bangalore - 560038",
    phone: "+91 80 4567 8901",
    hours: "Mon - Sat: 9:00 AM - 7:00 PM",
    mapUrl:
      "https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d3888.0!2d77.64!3d12.97!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x0%3A0x0!2zMTLCsDU4JzEyLjAiTiA3N8KwMzgnMjQuMCJF!5e0!3m2!1sen!2sin!4v1234567890",
  },
];

const faqs = [
  {
    q: "How do I book an appointment?",
    a: "You can book an appointment online through our website, call us directly, or visit our reception desk. Online booking is available 24/7.",
  },
  {
    q: "What are the consultation fees?",
    a: "Consultation fees vary by department and specialist. Fees typically range from ₹500 to ₹2,000. Please check the specific doctor's profile for exact pricing.",
  },
  {
    q: "Do you accept health insurance?",
    a: "Yes, we accept most major health insurance plans. Please bring your insurance card and ID when visiting. Our billing team can help verify your coverage.",
  },
  {
    q: "Is parking available?",
    a: "Yes, free parking is available at both our branches. Valet parking is also available at the Koramangala branch.",
  },
  {
    q: "Do you offer telemedicine consultations?",
    a: "Yes, we offer video consultations for follow-up visits and certain types of consultations. You can book a telemedicine appointment through our online portal.",
  },
  {
    q: "What should I bring for my first visit?",
    a: "Please bring your photo ID, insurance card (if applicable), any previous medical records, current medications list, and your referral letter if you have one.",
  },
];

export function ContactPage() {
  const router = useRouter();
  const settings = useClinicPublic();
  const [submitted, setSubmitted] = useState(false);
  const [expandedFaq, setExpandedFaq] = useState<number | null>(null);
  const {
    formState: { errors, isSubmitting },
    handleSubmit,
    register,
    reset,
    setError,
  } = useForm<ContactEnquiryFormValues>({
    resolver: zodResolver(contactEnquirySchema),
    defaultValues: {
      name: "",
      email: "",
      phone: "",
      subject: "",
      message: "",
    },
  });
  const clinicInfo = {
    ...clinicInfoFallback,
    name: settings.clinicName || clinicInfoFallback.name,
    phone: settings.phoneNumber || clinicInfoFallback.phone,
    email: settings.emailAddress || clinicInfoFallback.email,
    appointmentEmail:
      settings.emailAddress || clinicInfoFallback.appointmentEmail,
  };

  const onSubmit = handleSubmit(async (values) => {
    try {
      await submitPublicContactEnquiry({
        name: values.name.trim(),
        email: values.email.trim(),
        phone: values.phone?.trim() || undefined,
        subject: values.subject.trim(),
        message: values.message.trim(),
      });
      setSubmitted(true);
      setTimeout(() => setSubmitted(false), 4000);
      reset();
    } catch (error) {
      setError("root", {
        message:
          error instanceof Error
            ? error.message
            : "Unable to submit your message. Please try again.",
      });
    }
  });

  return (
    <div>
      {/* Page Header */}
      <div className="bg-gradient-to-r from-[var(--brand-primary)]/10 to-[var(--brand-primary)]/5 dark:from-[var(--brand-primary)]/5 dark:to-transparent border-b border-gray-200 dark:border-zinc-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 md:py-14">
          <Badge className="bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] border-[var(--brand-primary)]/20 mb-3">
            Contact Us
          </Badge>
          <h1
            className="text-3xl md:text-4xl text-gray-900 dark:text-white mb-2"
            style={{ fontWeight: 700 }}
          >
            Get in Touch
          </h1>
          <p className="text-gray-600 dark:text-zinc-400 max-w-2xl">
            Have a question or need assistance? We&apos;re here to help. Reach
            out to us through any of the channels below.
          </p>
        </div>
      </div>

      {/* ═══════ Quick Contact Cards ═══════ */}
      <section className="py-12 md:py-16 bg-white dark:bg-gray-950">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {[
              {
                icon: Phone,
                title: "Call Us",
                value: clinicInfo.phone,
                subtitle: "Mon-Sat, 8AM-8PM",
                color: "text-blue-500 bg-blue-50 dark:bg-blue-900/20",
              },
              {
                icon: Mail,
                title: "Email Us",
                value: clinicInfo.email,
                subtitle: "We reply within 24 hours",
                color: "text-green-500 bg-green-50 dark:bg-green-900/20",
              },
              {
                icon: MapPin,
                title: "Visit Us",
                value: "Koramangala, Bangalore",
                subtitle: "123, 5th Main Road",
                color: "text-red-500 bg-red-50 dark:bg-red-900/20",
              },
              {
                icon: Clock,
                title: "Working Hours",
                value: clinicInfo.hours,
                subtitle: clinicInfo.sundayHours,
                color: "text-purple-500 bg-purple-50 dark:bg-purple-900/20",
              },
            ].map((item) => (
              <div
                key={item.title}
                className="bg-white dark:bg-gray-950 rounded-xl border border-gray-200 dark:border-zinc-800 p-5 text-center hover:border-[var(--brand-primary)]/30 hover:shadow-md transition-all"
              >
                <div
                  className={`w-12 h-12 rounded-xl ${item.color} flex items-center justify-center mx-auto mb-3`}
                >
                  <item.icon className="w-6 h-6" />
                </div>
                <h3
                  className="text-sm text-gray-900 dark:text-white mb-1"
                  style={{ fontWeight: 600 }}
                >
                  {item.title}
                </h3>
                <p
                  className="text-xs text-gray-700 dark:text-zinc-300"
                  style={{ fontWeight: 500 }}
                >
                  {item.value}
                </p>
                <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 mt-0.5">
                  {item.subtitle}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ═══════ Contact Form + Info ═══════ */}
      <section className="py-12 md:py-16 bg-gray-50 dark:bg-gray-900/50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid md:grid-cols-5 gap-8">
            {/* Form */}
            <div className="md:col-span-3">
              <div className="bg-white dark:bg-gray-950 rounded-xl border border-gray-200 dark:border-zinc-800 p-6 md:p-8">
                <div className="flex items-center gap-2 mb-1">
                  <MessageSquare className="w-5 h-5 text-[var(--brand-primary)]" />
                  <h2
                    className="text-lg text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    Send Us a Message
                  </h2>
                </div>
                <p className="text-sm text-gray-500 dark:text-zinc-400 mb-6">
                  Fill out the form below and we&apos;ll get back to you as soon
                  as possible.
                </p>

                {submitted ? (
                  <div className="flex flex-col items-center justify-center py-12 text-center">
                    <div className="w-14 h-14 rounded-full bg-green-100 dark:bg-green-900/20 flex items-center justify-center mb-4">
                      <CheckCircle className="w-7 h-7 text-green-600" />
                    </div>
                    <h3
                      className="text-lg text-gray-900 dark:text-white mb-1"
                      style={{ fontWeight: 600 }}
                    >
                      Message Sent!
                    </h3>
                    <p className="text-sm text-gray-500 dark:text-zinc-400 max-w-sm">
                      Thank you for reaching out. Our team will review your
                      message and respond within 24 hours.
                    </p>
                  </div>
                ) : (
                  <form onSubmit={onSubmit} className="space-y-4">
                    <div className="grid sm:grid-cols-2 gap-4">
                      <div>
                        <label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                          Full Name <span className="text-red-500">*</span>
                        </label>
                        <Input placeholder="John Doe" {...register("name")} />
                        {errors.name ? (
                          <p className="text-[0.6875rem] text-red-500 mt-1">
                            {errors.name.message}
                          </p>
                        ) : null}
                      </div>
                      <div>
                        <label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                          Email <span className="text-red-500">*</span>
                        </label>
                        <Input
                          type="email"
                          placeholder="john@example.com"
                          {...register("email")}
                        />
                        {errors.email ? (
                          <p className="text-[0.6875rem] text-red-500 mt-1">
                            {errors.email.message}
                          </p>
                        ) : null}
                      </div>
                    </div>
                    <div className="grid sm:grid-cols-2 gap-4">
                      <div>
                        <label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                          Phone Number
                        </label>
                        <Input
                          placeholder="+91 98765 43210"
                          {...register("phone")}
                        />
                        {errors.phone ? (
                          <p className="text-[0.6875rem] text-red-500 mt-1">
                            {errors.phone.message}
                          </p>
                        ) : null}
                      </div>
                      <div>
                        <label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                          Subject <span className="text-red-500">*</span>
                        </label>
                        <Input
                          placeholder="How can we help?"
                          {...register("subject")}
                        />
                        {errors.subject ? (
                          <p className="text-[0.6875rem] text-red-500 mt-1">
                            {errors.subject.message}
                          </p>
                        ) : null}
                      </div>
                    </div>
                    <div>
                      <label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                        Message <span className="text-red-500">*</span>
                      </label>
                      <textarea
                        rows={5}
                        placeholder="Tell us more about your inquiry..."
                        {...register("message")}
                        className="w-full rounded-md border border-gray-200 dark:border-zinc-800 bg-transparent px-3 py-2 text-sm text-gray-900 dark:text-white placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]/40 focus:border-[var(--brand-primary)]"
                      />
                      {errors.message ? (
                        <p className="text-[0.6875rem] text-red-500 mt-1">
                          {errors.message.message}
                        </p>
                      ) : null}
                    </div>
                    {errors.root ? (
                      <p className="text-xs text-red-500">
                        {errors.root.message}
                      </p>
                    ) : null}
                    <Button
                      type="submit"
                      disabled={isSubmitting}
                      className="bg-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/90 text-white px-6"
                    >
                      <Send className="w-4 h-4 mr-2" />
                      {isSubmitting ? "Sending..." : "Send Message"}
                    </Button>
                  </form>
                )}
              </div>
            </div>

            {/* Right Info */}
            <div className="md:col-span-2 space-y-5">
              {/* Emergency */}
              <div className="bg-red-50 dark:bg-red-900/10 rounded-xl border border-red-200 dark:border-red-900/30 p-5">
                <div className="flex items-center gap-2 mb-2">
                  <Phone className="w-4 h-4 text-red-600" />
                  <h3
                    className="text-sm text-red-700 dark:text-red-400"
                    style={{ fontWeight: 600 }}
                  >
                    Emergency Helpline
                  </h3>
                </div>
                <p
                  className="text-xl text-red-700 dark:text-red-400 mb-1"
                  style={{ fontWeight: 700 }}
                >
                  {clinicInfo.emergencyPhone}
                </p>
                <p className="text-xs text-red-600/70 dark:text-red-400/70">
                  Available 24/7 for medical emergencies
                </p>
              </div>

              {/* Appointment */}
              <div className="bg-[var(--brand-primary)]/5 dark:bg-[var(--brand-primary)]/10 rounded-xl border border-[var(--brand-primary)]/20 p-5">
                <div className="flex items-center gap-2 mb-2">
                  <Calendar className="w-4 h-4 text-[var(--brand-primary)]" />
                  <h3
                    className="text-sm text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    Book Appointment
                  </h3>
                </div>
                <p className="text-xs text-gray-600 dark:text-zinc-400 mb-3">
                  Skip the wait — book your appointment online and choose your
                  preferred doctor, date, and time.
                </p>
                <Button
                  size="sm"
                  className="w-full bg-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/90 text-white text-xs"
                  onClick={() => router.push("/book-appointment?restart=1")}
                >
                  Book Online Now
                  <ArrowRight className="w-3.5 h-3.5 ml-1.5" />
                </Button>
              </div>

              {/* Useful Contacts */}
              <div className="bg-white dark:bg-gray-950 rounded-xl border border-gray-200 dark:border-zinc-800 p-5">
                <h3
                  className="text-sm text-gray-900 dark:text-white mb-4"
                  style={{ fontWeight: 600 }}
                >
                  Useful Contacts
                </h3>
                <div className="space-y-3">
                  {[
                    {
                      label: "General Inquiry",
                      value: clinicInfo.phone,
                      icon: Phone,
                    },
                    {
                      label: "Appointments",
                      value: clinicInfo.appointmentEmail,
                      icon: Calendar,
                    },
                    {
                      label: "General Email",
                      value: clinicInfo.email,
                      icon: Mail,
                    },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="flex items-center gap-3 py-2 border-b border-gray-100 dark:border-zinc-800 last:border-0"
                    >
                      <div className="w-8 h-8 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center shrink-0">
                        <item.icon className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                          {item.label}
                        </div>
                        <div
                          className="text-xs text-gray-900 dark:text-white truncate"
                          style={{ fontWeight: 500 }}
                        >
                          {item.value}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ═══════ Branches / Locations ═══════ */}
      <section className="py-12 md:py-16 bg-white dark:bg-gray-950">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-10">
            <h2
              className="text-2xl md:text-3xl text-gray-900 dark:text-white mb-2"
              style={{ fontWeight: 700 }}
            >
              Our Locations
            </h2>
            <p className="text-gray-600 dark:text-zinc-400 max-w-xl mx-auto">
              Visit us at any of our conveniently located branches in Bangalore.
            </p>
          </div>

          <div className="grid md:grid-cols-2 gap-6">
            {branches.map((branch) => (
              <div
                key={branch.name}
                className="bg-white dark:bg-gray-950 rounded-xl border border-gray-200 dark:border-zinc-800 overflow-hidden hover:border-[var(--brand-primary)]/30 hover:shadow-md transition-all"
              >
                {/* Map placeholder */}
                <div className="h-48 bg-gray-100 dark:bg-zinc-900 relative overflow-hidden">
                  <iframe
                    src={branch.mapUrl}
                    width="100%"
                    height="100%"
                    style={{ border: 0 }}
                    allowFullScreen
                    loading="lazy"
                    referrerPolicy="no-referrer-when-downgrade"
                    title={branch.name}
                    className="grayscale opacity-70"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-white/20 to-transparent dark:from-black/20 pointer-events-none" />
                </div>

                <div className="p-5">
                  <h3
                    className="text-sm text-gray-900 dark:text-white mb-3"
                    style={{ fontWeight: 600 }}
                  >
                    {branch.name}
                  </h3>
                  <div className="space-y-2">
                    <div className="flex items-start gap-2">
                      <MapPin className="w-3.5 h-3.5 text-[var(--brand-primary)] mt-0.5 shrink-0" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        {branch.address}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Phone className="w-3.5 h-3.5 text-[var(--brand-primary)] shrink-0" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        {branch.phone}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Clock className="w-3.5 h-3.5 text-[var(--brand-primary)] shrink-0" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        {branch.hours}
                      </span>
                    </div>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="mt-4 text-xs border-gray-300 dark:border-zinc-700"
                    onClick={() =>
                      window.open(
                        `https://www.google.com/maps/search/${encodeURIComponent(branch.address)}`,
                        "_blank",
                      )
                    }
                  >
                    <MapPin className="w-3.5 h-3.5 mr-1.5" />
                    Get Directions
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ═══════ FAQs ═══════ */}
      <section className="py-12 md:py-16 bg-gray-50 dark:bg-gray-900/50">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-10">
            <h2
              className="text-2xl md:text-3xl text-gray-900 dark:text-white mb-2"
              style={{ fontWeight: 700 }}
            >
              Frequently Asked Questions
            </h2>
            <p className="text-gray-600 dark:text-zinc-400">
              Quick answers to common questions.
            </p>
          </div>

          <div className="space-y-3">
            {faqs.map((faq, idx) => (
              <div
                key={idx}
                className="bg-white dark:bg-gray-950 rounded-xl border border-gray-200 dark:border-zinc-800 overflow-hidden"
              >
                <button
                  onClick={() =>
                    setExpandedFaq(expandedFaq === idx ? null : idx)
                  }
                  className="w-full flex items-center justify-between p-5 text-left"
                >
                  <span
                    className="text-sm text-gray-900 dark:text-white pr-4"
                    style={{ fontWeight: 500 }}
                  >
                    {faq.q}
                  </span>
                  <span
                    className="text-gray-400 shrink-0 transition-transform duration-200"
                    style={{
                      transform:
                        expandedFaq === idx ? "rotate(45deg)" : "rotate(0deg)",
                    }}
                  >
                    +
                  </span>
                </button>
                {expandedFaq === idx && (
                  <div className="px-5 pb-5 -mt-1">
                    <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                      {faq.a}
                    </p>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ═══════ CTA ═══════ */}
      <section className="py-12 md:py-16 bg-[var(--brand-primary)]">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <h2
            className="text-2xl md:text-3xl text-white mb-3"
            style={{ fontWeight: 700 }}
          >
            Still Have Questions?
          </h2>
          <p className="text-white/80 mb-6">
            Our team is always ready to assist you. Call us or book an
            appointment today.
          </p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <Button
              size="lg"
              className="bg-white text-[var(--brand-primary)] hover:bg-white/90 px-8"
              onClick={() => router.push("/book-appointment?restart=1")}
            >
              <Calendar className="w-4 h-4 mr-2" />
              Book Appointment
            </Button>
            <Button
              size="lg"
              className="border border-white/40 bg-transparent text-white hover:bg-white/10 px-8"
            >
              <Phone className="w-4 h-4 mr-2" />
              Call: {clinicInfo.phone}
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
