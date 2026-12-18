"use client";

// @ts-nocheck
import { useRouter } from "next/navigation";
import {
  ArrowLeft, Award, Clock, MapPin, Calendar,
  Phone, Mail, Star, CheckCircle, Stethoscope,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { useClinicPublic } from "@/components/tenant/features/clinic-frontend/clinic-public-context";
import { formatCurrencyAmount } from "@/lib/currency-format";
import {
  ensureDoctorDisplayName,
  type PublicDoctorDetail,
} from "@/services/clinic-public.service";

const dayOrder = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export function DoctorProfilePage({
  doctor,
}: {
  doctor: PublicDoctorDetail | null;
}) {
  const router = useRouter();
  const clinicSettings = useClinicPublic();
  const formatClinicAmount = (amount: number) =>
    formatCurrencyAmount(amount, clinicSettings.currency);

  if (!doctor) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-20 text-center">
        <h2 className="text-xl text-gray-900 dark:text-white mb-2" style={{ fontWeight: 600 }}>Doctor Not Found</h2>
        <p className="text-sm text-gray-500 mb-4">The doctor profile you&apos;re looking for doesn&apos;t exist.</p>
        <Button onClick={() => router.push("/doctors")}>Back to Doctors</Button>
      </div>
    );
  }

  const sessions = doctor.scheduleSessions || [];
  const groupedSessions = dayOrder
    .filter((day) => sessions.some((s) => s.day === day))
    .map((day) => ({
      day,
      slots: sessions.filter((s) => s.day === day),
    }));
  const doctorName = ensureDoctorDisplayName(doctor.name);
  const specialization = doctor.specialization || doctor.department || "General Medicine";
  const department = doctor.department || specialization;
  const designation = doctor.designation || "Consultant";
  const qualification = doctor.qualification || "Medical Specialist";
  const experience = doctor.experience || "Experienced";
  const clinicPhone = clinicSettings.phoneNumber || "+91 80 4567 8900";
  const clinicEmail = clinicSettings.emailAddress || "info@klinivate.com";
  const bio =
    doctor.bio ||
    `${doctorName} is a highly experienced ${specialization.toLowerCase()} specialist with ${experience} of clinical practice. Currently serving as ${designation} in the ${department} department, ${doctorName.split(" ")[1] || doctorName} is known for providing compassionate and evidence-based medical care. With a strong academic background (${qualification}), they bring a wealth of knowledge and expertise to every patient interaction.`;

  return (
    <div>
      {/* Header */}
      <div className="bg-gradient-to-r from-[var(--brand-primary)]/10 to-[var(--brand-primary)]/5 dark:from-[var(--brand-primary)]/5 dark:to-transparent border-b border-gray-200 dark:border-zinc-800">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 md:py-12">
          <button
            onClick={() => router.push("/doctors")}
            className="flex items-center gap-1.5 text-sm text-gray-500 dark:text-zinc-400 hover:text-[var(--brand-primary)] mb-6 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" /> Back to Doctors
          </button>

          <div className="flex flex-col md:flex-row md:items-center gap-5">
            <Avatar className="w-24 h-24 md:w-28 md:h-28 shrink-0">
              <AvatarFallback
                className="text-white text-3xl"
                style={{ backgroundColor: "var(--brand-primary)" }}
              >
                {doctor.avatar}
              </AvatarFallback>
            </Avatar>
            <div className="flex-1">
              <div className="flex flex-col md:flex-row md:items-center gap-2 mb-1">
                <h1 className="text-2xl md:text-3xl text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>
                  {doctorName}
                </h1>
                <Badge className="w-fit bg-green-100 dark:bg-green-900/20 text-green-700 dark:text-green-400 border-green-200 dark:border-green-800">
                  <CheckCircle className="w-3 h-3 mr-1" /> Verified
                </Badge>
              </div>
              <p className="text-[var(--brand-primary)] mb-0.5" style={{ fontWeight: 500 }}>{specialization}</p>
              <p className="text-sm text-gray-500 dark:text-zinc-400">{department} &middot; {designation}</p>
              <p className="text-xs text-gray-500 dark:text-zinc-400 mt-1">{qualification}</p>

              <div className="flex flex-wrap gap-4 mt-4">
                <div className="flex items-center gap-1.5 text-sm text-gray-600 dark:text-zinc-400">
                  <Award className="w-4 h-4 text-[var(--brand-primary)]" /> {experience}
                </div>
                {doctor.consultationFee > 0 && (
                  <div className="flex items-center gap-1.5 text-sm text-gray-600 dark:text-zinc-400">
                    <span className="text-[var(--brand-primary)]" style={{ fontWeight: 600 }}>
                      {formatClinicAmount(doctor.consultationFee)}
                    </span>
                  </div>
                )}
                <div className="flex items-center gap-1.5 text-sm text-gray-600 dark:text-zinc-400">
                  <MapPin className="w-4 h-4 text-[var(--brand-primary)]" /> {doctor.branch || "Main branch"}
                </div>
              </div>
            </div>

            <div className="shrink-0">
              <Button
                size="lg"
                className="bg-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/90 text-white px-8"
                onClick={() =>
                  router.push(
                    `/book-appointment?doctor=${doctor.id}&restart=1`,
                  )
                }
              >
                <Calendar className="w-4 h-4 mr-2" />
                Book Appointment
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="grid md:grid-cols-3 gap-6">
          {/* Left - Main Content */}
          <div className="md:col-span-2 space-y-6">
            {/* About */}
            <div className="bg-white dark:bg-gray-950 rounded-xl border border-gray-200 dark:border-zinc-800 p-6">
              <h2 className="text-lg text-gray-900 dark:text-white mb-3" style={{ fontWeight: 600 }}>
                About {doctorName}
              </h2>
              <p className="text-sm text-gray-600 dark:text-zinc-400 leading-relaxed">
                {bio}
              </p>
            </div>

            {/* Schedule */}
            <div className="bg-white dark:bg-gray-950 rounded-xl border border-gray-200 dark:border-zinc-800 p-6">
              <h2 className="text-lg text-gray-900 dark:text-white mb-4" style={{ fontWeight: 600 }}>
                <Clock className="w-5 h-5 inline-block mr-2 text-[var(--brand-primary)]" />
                Weekly Schedule
              </h2>
              {groupedSessions.length > 0 ? (
                <div className="space-y-3">
                  {groupedSessions.map(({ day, slots }) => (
                    <div key={day} className="flex items-start gap-4 py-2.5 border-b border-gray-100 dark:border-zinc-800 last:border-0">
                      <span className="text-sm text-gray-900 dark:text-white w-28 shrink-0" style={{ fontWeight: 500 }}>
                        {day}
                      </span>
                      <div className="flex flex-wrap gap-2">
                        {slots.map((slot) => (
                          <Badge
                            key={slot.id}
                            variant="outline"
                            className="text-xs px-2.5 py-1 border-gray-200 dark:border-zinc-700"
                          >
                            <Clock className="w-3 h-3 mr-1 text-[var(--brand-primary)]" />
                            {slot.startTime} - {slot.endTime}
                            <span className="ml-1.5 text-[0.625rem] text-gray-400">({slot.type})</span>
                          </Badge>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-gray-500 dark:text-zinc-400">No schedule information available.</p>
              )}
            </div>

            {/* Specializations */}
            <div className="bg-white dark:bg-gray-950 rounded-xl border border-gray-200 dark:border-zinc-800 p-6">
              <h2 className="text-lg text-gray-900 dark:text-white mb-4" style={{ fontWeight: 600 }}>
                <Stethoscope className="w-5 h-5 inline-block mr-2 text-[var(--brand-primary)]" />
                Areas of Expertise
              </h2>
              <div className="flex flex-wrap gap-2">
                {[
                  specialization,
                  `${department} Care`,
                  "Diagnostic Procedures",
                  "Preventive Care",
                  "Patient Counseling",
                ].map((s) => (
                  <Badge
                    key={s}
                    variant="outline"
                    className="text-xs px-3 py-1.5 bg-[var(--brand-primary)]/5 border-[var(--brand-primary)]/20 text-[var(--brand-primary)]"
                  >
                    <CheckCircle className="w-3 h-3 mr-1" /> {s}
                  </Badge>
                ))}
              </div>
            </div>
          </div>

          {/* Right Sidebar */}
          <div className="space-y-5">
            {/* Quick Info */}
            <div className="bg-white dark:bg-gray-950 rounded-xl border border-gray-200 dark:border-zinc-800 p-5">
              <h3 className="text-sm text-gray-900 dark:text-white mb-4" style={{ fontWeight: 600 }}>Quick Information</h3>
              <div className="space-y-3">
                <div className="flex items-center justify-between py-2 border-b border-gray-100 dark:border-zinc-800">
                  <span className="text-xs text-gray-500 dark:text-zinc-400">Experience</span>
                  <span className="text-xs text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>{experience}</span>
                </div>
                <div className="flex items-center justify-between py-2 border-b border-gray-100 dark:border-zinc-800">
                  <span className="text-xs text-gray-500 dark:text-zinc-400">Department</span>
                  <span className="text-xs text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>{department}</span>
                </div>
                <div className="flex items-center justify-between py-2 border-b border-gray-100 dark:border-zinc-800">
                  <span className="text-xs text-gray-500 dark:text-zinc-400">Designation</span>
                  <span className="text-xs text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>{designation}</span>
                </div>
                {doctor.consultationFee > 0 && (
                  <div className="flex items-center justify-between py-2 border-b border-gray-100 dark:border-zinc-800">
                    <span className="text-xs text-gray-500 dark:text-zinc-400">Consultation Fee</span>
                    <span className="text-xs text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                      {formatClinicAmount(doctor.consultationFee)}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between py-2 border-b border-gray-100 dark:border-zinc-800">
                  <span className="text-xs text-gray-500 dark:text-zinc-400">License No.</span>
                  <span className="text-xs text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>{doctor.licenseNo || "Available on request"}</span>
                </div>
                <div className="flex items-center justify-between py-2">
                  <span className="text-xs text-gray-500 dark:text-zinc-400">Working Days</span>
                  <span className="text-xs text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>{doctor.workingDays || "As scheduled"}</span>
                </div>
              </div>
            </div>

            {/* Contact */}
            <div className="bg-white dark:bg-gray-950 rounded-xl border border-gray-200 dark:border-zinc-800 p-5">
              <h3 className="text-sm text-gray-900 dark:text-white mb-4" style={{ fontWeight: 600 }}>Contact</h3>
              <div className="space-y-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center">
                    <Phone className="w-4 h-4 text-[var(--brand-primary)]" />
                  </div>
                  <span className="text-sm text-gray-600 dark:text-zinc-400">{clinicPhone}</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center">
                    <Mail className="w-4 h-4 text-[var(--brand-primary)]" />
                  </div>
                  <span className="text-sm text-gray-600 dark:text-zinc-400 break-all">{clinicEmail}</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center">
                    <MapPin className="w-4 h-4 text-[var(--brand-primary)]" />
                  </div>
                  <span className="text-sm text-gray-600 dark:text-zinc-400">{doctor.branch || clinicSettings.clinicName}</span>
                </div>
              </div>
            </div>

            {/* Book CTA */}
            <div className="bg-gradient-to-br from-[var(--brand-primary)] to-[#1e7da3] rounded-xl p-5 text-white text-center">
              <Calendar className="w-8 h-8 mx-auto mb-2 opacity-80" />
              <h3 className="text-sm mb-1" style={{ fontWeight: 600 }}>Need an Appointment?</h3>
              <p className="text-xs text-white/70 mb-4">Book your slot with {doctorName}</p>
              <Button
                className="w-full bg-white text-[var(--brand-primary)] hover:bg-white/90"
                size="sm"
                onClick={() =>
                  router.push(
                    `/book-appointment?doctor=${doctor.id}&restart=1`,
                  )
                }
              >
                Book Now
              </Button>
            </div>

            {/* Rating */}
            <div className="bg-white dark:bg-gray-950 rounded-xl border border-gray-200 dark:border-zinc-800 p-5 text-center">
              <div className="flex items-center justify-center gap-1 mb-1">
                {[1, 2, 3, 4, 5].map((i) => (
                  <Star key={i} className="w-5 h-5 text-amber-400 fill-amber-400" />
                ))}
              </div>
              <div className="text-2xl text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>4.9</div>
              <div className="text-xs text-gray-500 dark:text-zinc-400 mt-0.5">Based on 127 reviews</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}




