"use client";

// @ts-nocheck
import { useRouter } from "next/navigation";
import {
  Heart, Brain, Bone, Baby, Stethoscope, Sparkles,
  ArrowRight, Calendar, CheckCircle, Microscope, Pill,
  Activity, Syringe, Eye, Ear,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ImageWithFallback } from "@/components/tenant/features/clinic-frontend/components/ImageWithFallback";

const facilityImage = "https://images.unsplash.com/photo-1764727291644-5dcb0b1a0375?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxtb2Rlcm4lMjBob3NwaXRhbCUyMGZhY2lsaXR5JTIwaW50ZXJpb3J8ZW58MXx8fHwxNzczMTI5MDM2fDA&ixlib=rb-4.1.0&q=80&w=1080&utm_source=figma&utm_medium=referral";
const labImage = "https://images.unsplash.com/photo-1601839215170-6ce5854968d6?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxob3NwaXRhbCUyMGxhYm9yYXRvcnklMjBlcXVpcG1lbnQlMjBtZWRpY2FsfGVufDF8fHx8MTc3MzEyOTAzN3ww&ixlib=rb-4.1.0&q=80&w=1080&utm_source=figma&utm_medium=referral";

const departments = [
  { name: "Cardiology", icon: Heart, color: "text-red-500 bg-red-50 dark:bg-red-900/20", desc: "Comprehensive cardiac care including interventional procedures, echocardiography, stress testing, and preventive cardiology programs.", features: ["Angioplasty & Stenting", "Echocardiography", "Cardiac Rehabilitation", "Heart Failure Management"] },
  { name: "Dermatology", icon: Sparkles, color: "text-pink-500 bg-pink-50 dark:bg-pink-900/20", desc: "Advanced skin care covering clinical dermatology, cosmetic treatments, laser therapy, and hair restoration services.", features: ["Laser Treatments", "Skin Biopsy", "Cosmetic Procedures", "Acne & Eczema Care"] },
  { name: "Orthopedics", icon: Bone, color: "text-orange-500 bg-orange-50 dark:bg-orange-900/20", desc: "Expert musculoskeletal care including joint replacements, sports medicine, fracture management, and spine surgery.", features: ["Joint Replacement", "Sports Medicine", "Fracture Care", "Spine Surgery"] },
  { name: "Pediatrics", icon: Baby, color: "text-blue-500 bg-blue-50 dark:bg-blue-900/20", desc: "Complete child healthcare from newborn screening to adolescent medicine, vaccinations, and developmental assessments.", features: ["Newborn Care", "Vaccinations", "Growth Monitoring", "Pediatric Emergency"] },
  { name: "Gynecology", icon: Stethoscope, color: "text-purple-500 bg-purple-50 dark:bg-purple-900/20", desc: "Comprehensive women's health services including obstetrics, reproductive care, laparoscopic surgery, and prenatal programs.", features: ["Prenatal Care", "Laparoscopic Surgery", "Fertility Services", "Routine Screenings"] },
  { name: "General Medicine", icon: Brain, color: "text-teal-500 bg-teal-50 dark:bg-teal-900/20", desc: "Primary care, preventive health, chronic disease management, and diagnostic medicine for patients of all ages.", features: ["Health Checkups", "Chronic Disease Mgmt", "Diabetes Care", "Hypertension Control"] },
];

const diagnosticServices = [
  { name: "Laboratory Services", icon: Microscope, desc: "State-of-the-art pathology lab with quick turnaround times for blood work, biopsies, and specialized tests." },
  { name: "Pharmacy", icon: Pill, desc: "In-house pharmacy with genuine medicines, competitive pricing, and home delivery options." },
  { name: "Radiology & Imaging", icon: Activity, desc: "Advanced imaging including digital X-ray, ultrasound, CT scan, and MRI services." },
  { name: "Vaccination Center", icon: Syringe, desc: "Comprehensive vaccination programs for children and adults, including travel vaccines." },
  { name: "Eye Care", icon: Eye, desc: "Complete ophthalmic services including vision testing, cataract surgery, and retinal screening." },
  { name: "ENT Services", icon: Ear, desc: "Diagnosis and treatment for ear, nose, and throat conditions with modern endoscopic procedures." },
];

export function ServicesPage() {
  const router = useRouter();

  return (
    <div>
      {/* Page Header */}
      <div className="bg-gradient-to-r from-[var(--brand-primary)]/10 to-[var(--brand-primary)]/5 dark:from-[var(--brand-primary)]/5 dark:to-transparent border-b border-gray-200 dark:border-zinc-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 md:py-14">
          <Badge className="bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] border-[var(--brand-primary)]/20 mb-3">
            Our Services
          </Badge>
          <h1 className="text-3xl md:text-4xl text-gray-900 dark:text-white mb-2" style={{ fontWeight: 700 }}>
            Comprehensive Healthcare Services
          </h1>
          <p className="text-gray-600 dark:text-zinc-400 max-w-2xl">
            We provide a wide range of medical services across multiple specialties, backed by experienced professionals and modern infrastructure.
          </p>
        </div>
      </div>

      {/* ═══════ Departments ═══════ */}
      <section className="py-12 md:py-16 bg-white dark:bg-gray-950">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-10">
            <h2 className="text-2xl md:text-3xl text-gray-900 dark:text-white mb-2" style={{ fontWeight: 700 }}>
              Clinical Departments
            </h2>
            <p className="text-gray-600 dark:text-zinc-400 max-w-xl mx-auto">
              Our specialized departments are staffed with board-certified doctors and equipped with the latest medical technology.
            </p>
          </div>

          <div className="space-y-5">
            {departments.map((dept) => (
              <div
                key={dept.name}
                className="bg-white dark:bg-gray-950 rounded-xl border border-gray-200 dark:border-zinc-800 overflow-hidden hover:border-[var(--brand-primary)]/30 hover:shadow-md transition-all"
              >
                <div className="p-6 md:p-8">
                  <div className="flex flex-col md:flex-row md:items-start gap-5">
                    <div className={`w-14 h-14 rounded-xl ${dept.color} flex items-center justify-center shrink-0`}>
                      <dept.icon className="w-7 h-7" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2 mb-2">
                        <h3 className="text-lg text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                          {dept.name}
                        </h3>
                        <Button
                          variant="outline"
                          size="sm"
                          className="w-fit text-xs border-gray-300 dark:border-zinc-700"
                          onClick={() => router.push(`/doctors?dept=${encodeURIComponent(dept.name)}`)}
                        >
                          View Doctors <ArrowRight className="w-3.5 h-3.5 ml-1.5" />
                        </Button>
                      </div>
                      <p className="text-sm text-gray-600 dark:text-zinc-400 leading-relaxed mb-4">
                        {dept.desc}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {dept.features.map((f) => (
                          <span
                            key={f}
                            className="inline-flex items-center gap-1 text-xs text-gray-600 dark:text-zinc-400 bg-gray-50 dark:bg-zinc-900 px-2.5 py-1 rounded-full"
                          >
                            <CheckCircle className="w-3 h-3 text-[var(--brand-primary)]" />
                            {f}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ═══════ Facility Highlight ═══════ */}
      <section className="py-12 md:py-16 bg-gray-50 dark:bg-gray-900/50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid md:grid-cols-2 gap-10 items-center">
            <div className="rounded-2xl overflow-hidden">
              <ImageWithFallback
                src={facilityImage}
                alt="Modern hospital facility"
                className="w-full h-[340px] object-cover rounded-2xl"
              />
            </div>
            <div>
              <Badge className="bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] border-[var(--brand-primary)]/20 mb-3">
                World-Class Facility
              </Badge>
              <h2 className="text-2xl md:text-3xl text-gray-900 dark:text-white mb-3" style={{ fontWeight: 700 }}>
                State-of-the-Art Infrastructure
              </h2>
              <p className="text-gray-600 dark:text-zinc-400 leading-relaxed mb-5">
                Our hospital is equipped with the latest medical technology and infrastructure designed for patient comfort and safety. From advanced operating theatres to comfortable recovery rooms, every aspect of our facility is built to ensure the best possible care.
              </p>
              <div className="grid grid-cols-2 gap-4">
                {[
                  { val: "50+", label: "Hospital Beds" },
                  { val: "8", label: "Operation Theatres" },
                  { val: "24/7", label: "Emergency Services" },
                  { val: "100+", label: "Staff Members" },
                ].map((s) => (
                  <div key={s.label} className="bg-white dark:bg-gray-950 rounded-lg border border-gray-200 dark:border-zinc-800 p-3 text-center">
                    <div className="text-xl text-[var(--brand-primary)]" style={{ fontWeight: 700 }}>{s.val}</div>
                    <div className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 mt-0.5">{s.label}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ═══════ Diagnostic & Support Services ═══════ */}
      <section className="py-12 md:py-16 bg-white dark:bg-gray-950">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-10">
            <h2 className="text-2xl md:text-3xl text-gray-900 dark:text-white mb-2" style={{ fontWeight: 700 }}>
              Diagnostic & Support Services
            </h2>
            <p className="text-gray-600 dark:text-zinc-400 max-w-xl mx-auto">
              Comprehensive diagnostic and ancillary services to support your complete healthcare journey.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {diagnosticServices.map((svc) => (
              <div
                key={svc.name}
                className="bg-white dark:bg-gray-950 rounded-xl border border-gray-200 dark:border-zinc-800 p-6 hover:border-[var(--brand-primary)]/30 hover:shadow-md transition-all"
              >
                <div className="w-11 h-11 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center mb-4">
                  <svc.icon className="w-5 h-5 text-[var(--brand-primary)]" />
                </div>
                <h3 className="text-sm text-gray-900 dark:text-white mb-2" style={{ fontWeight: 600 }}>
                  {svc.name}
                </h3>
                <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">{svc.desc}</p>
              </div>
            ))}
          </div>

          <div className="mt-8 text-center">
            <div className="rounded-2xl overflow-hidden inline-block">
              <ImageWithFallback
                src={labImage}
                alt="Hospital laboratory"
                className="w-full max-w-2xl h-[240px] object-cover rounded-2xl"
              />
            </div>
          </div>
        </div>
      </section>

      {/* ═══════ CTA ═══════ */}
      <section className="py-12 md:py-16 bg-[var(--brand-primary)]">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <h2 className="text-2xl md:text-3xl text-white mb-3" style={{ fontWeight: 700 }}>
            Need a Consultation?
          </h2>
          <p className="text-white/80 mb-6">
            Book an appointment with one of our specialists today and get the care you deserve.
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
              variant="outline"
              size="lg"
              className="border border-white/40 bg-transparent text-white hover:bg-white/10 px-8"
              onClick={() => router.push("/doctors")}
            >
              Browse Our Doctors
              <ArrowRight className="w-4 h-4 ml-2" />
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}



