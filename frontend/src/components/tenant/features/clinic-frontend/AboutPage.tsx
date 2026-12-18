"use client";

// @ts-nocheck
import { useRouter } from "next/navigation";
import {
  Shield, Calendar, Users, Award, Heart,
  Target, Eye, ArrowRight, CheckCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { ImageWithFallback } from "@/components/tenant/features/clinic-frontend/components/ImageWithFallback";
import { useClinicPublic } from "@/components/tenant/features/clinic-frontend/clinic-public-context";
import {
  type PublicDoctorListItem,
} from "@/services/clinic-public.service";

const teamImage = "https://images.unsplash.com/photo-1659353888906-adb3e0041693?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxtZWRpY2FsJTIwdGVhbSUyMGRvY3RvcnMlMjBncm91cCUyMHBvcnRyYWl0fGVufDF8fHx8MTc3MzEyOTAzNnww&ixlib=rb-4.1.0&q=80&w=1080&utm_source=figma&utm_medium=referral";
const careImage = "https://images.unsplash.com/photo-1730181731678-b0210c061ac9?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxoZWFsdGhjYXJlJTIwbnVyc2UlMjBwYXRpZW50JTIwY2FyZXxlbnwxfHx8fDE3NzMxMjkwMzd8MA&ixlib=rb-4.1.0&q=80&w=1080&utm_source=figma&utm_medium=referral";

const milestones = [
  { year: "2018", title: "Founded", desc: "Klinivate Healthcare established with a vision to transform multi-specialty care." },
  { year: "2019", title: "First Expansion", desc: "Added Cardiology, Orthopedics, and Pediatrics departments with top specialists." },
  { year: "2021", title: "Digital Transformation", desc: "Launched online appointment booking, telemedicine, and digital health records." },
  { year: "2023", title: "Community Impact", desc: "Crossed 25,000 happy patients with a 98% satisfaction rate." },
  { year: "2025", title: "Multi-Branch", desc: "Expanded to two branches across Bangalore with 100+ staff members." },
];

const coreValues = [
  { icon: Heart, title: "Compassion", desc: "We treat every patient with empathy, kindness, and respect." },
  { icon: Shield, title: "Integrity", desc: "Transparent practices and ethical standards in everything we do." },
  { icon: Target, title: "Excellence", desc: "Continuously improving our skills, technology, and outcomes." },
  { icon: Users, title: "Teamwork", desc: "Collaborative care where every team member contributes to patient well-being." },
  { icon: Eye, title: "Innovation", desc: "Embracing the latest medical advancements and digital healthcare solutions." },
  { icon: Award, title: "Accountability", desc: "Taking ownership of patient outcomes and maintaining the highest standards." },
];

export function AboutPage({
  doctors,
}: {
  doctors: PublicDoctorListItem[];
}) {
  const router = useRouter();
  const settings = useClinicPublic();

  return (
    <div>
      {/* Page Header */}
      <div className="bg-gradient-to-r from-[var(--brand-primary)]/10 to-[var(--brand-primary)]/5 dark:from-[var(--brand-primary)]/5 dark:to-transparent border-b border-gray-200 dark:border-zinc-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 md:py-14">
          <Badge className="bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] border-[var(--brand-primary)]/20 mb-3">
            About Us
          </Badge>
          <h1 className="text-3xl md:text-4xl text-gray-900 dark:text-white mb-2" style={{ fontWeight: 700 }}>
            About {settings.clinicName || "Klinivate Healthcare"}
          </h1>
          <p className="text-gray-600 dark:text-zinc-400 max-w-2xl">
            Delivering world-class healthcare with compassion, innovation, and a commitment to excellence since 2018.
          </p>
        </div>
      </div>

      {/* ═══════ Our Story ═══════ */}
      <section className="py-12 md:py-16 bg-white dark:bg-gray-950">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid md:grid-cols-2 gap-10 items-center">
            <div>
              <Badge className="bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] border-[var(--brand-primary)]/20 mb-3">Our Story</Badge>
              <h2 className="text-2xl md:text-3xl text-gray-900 dark:text-white mb-4" style={{ fontWeight: 700 }}>
                From Vision to Reality
              </h2>
              <p className="text-gray-600 dark:text-zinc-400 leading-relaxed mb-4">
                Klinivate Healthcare was founded in 2018 with a simple yet powerful vision — to make quality multi-specialty healthcare accessible, affordable, and patient-centric. What started as a single clinic in Koramangala, Bangalore has grown into a trusted healthcare network serving thousands of patients every year.
              </p>
              <p className="text-gray-600 dark:text-zinc-400 leading-relaxed mb-6">
                Our team of board-certified specialists, supported by state-of-the-art technology and a dedicated support staff, works tirelessly to provide the highest standard of medical care. We believe that healthcare should be a seamless experience — from booking your first appointment to your complete recovery.
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                {[
                  { val: "15+", label: "Expert Doctors" },
                  { val: "25K+", label: "Patients Served" },
                  { val: "6+", label: "Departments" },
                  { val: "98%", label: "Satisfaction" },
                ].map((s) => (
                  <div key={s.label} className="text-center">
                    <div className="text-2xl text-[var(--brand-primary)]" style={{ fontWeight: 700 }}>{s.val}</div>
                    <div className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 mt-0.5">{s.label}</div>
                  </div>
                ))}
              </div>
            </div>
            <div className="rounded-2xl overflow-hidden">
              <ImageWithFallback
                src={teamImage}
                alt="Medical team"
                className="w-full h-[380px] object-cover rounded-2xl"
              />
            </div>
          </div>
        </div>
      </section>

      {/* ═══════ Mission & Vision ═══════ */}
      <section className="py-12 md:py-16 bg-gray-50 dark:bg-gray-900/50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid md:grid-cols-2 gap-6">
            <div className="bg-white dark:bg-gray-950 rounded-xl border border-gray-200 dark:border-zinc-800 p-8">
              <div className="w-12 h-12 rounded-xl bg-[var(--brand-primary)]/10 flex items-center justify-center mb-4">
                <Target className="w-6 h-6 text-[var(--brand-primary)]" />
              </div>
              <h3 className="text-xl text-gray-900 dark:text-white mb-3" style={{ fontWeight: 600 }}>Our Mission</h3>
              <p className="text-sm text-gray-600 dark:text-zinc-400 leading-relaxed">
                To provide comprehensive, compassionate, and affordable healthcare services that improve the quality of life for every patient we serve. We are committed to clinical excellence, ethical practices, and continuous innovation in medical care delivery.
              </p>
            </div>
            <div className="bg-white dark:bg-gray-950 rounded-xl border border-gray-200 dark:border-zinc-800 p-8">
              <div className="w-12 h-12 rounded-xl bg-[var(--brand-primary)]/10 flex items-center justify-center mb-4">
                <Eye className="w-6 h-6 text-[var(--brand-primary)]" />
              </div>
              <h3 className="text-xl text-gray-900 dark:text-white mb-3" style={{ fontWeight: 600 }}>Our Vision</h3>
              <p className="text-sm text-gray-600 dark:text-zinc-400 leading-relaxed">
                To be the most trusted and patient-preferred healthcare network in India, recognized for exceptional clinical outcomes, cutting-edge technology adoption, and a culture of empathy and care that sets new benchmarks in the healthcare industry.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ═══════ Core Values ═══════ */}
      <section className="py-12 md:py-16 bg-white dark:bg-gray-950">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-10">
            <h2 className="text-2xl md:text-3xl text-gray-900 dark:text-white mb-2" style={{ fontWeight: 700 }}>
              Our Core Values
            </h2>
            <p className="text-gray-600 dark:text-zinc-400 max-w-xl mx-auto">
              The principles that guide everything we do.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {coreValues.map((val) => (
              <div
                key={val.title}
                className="flex gap-4 p-5 rounded-xl border border-gray-200 dark:border-zinc-800 hover:border-[var(--brand-primary)]/30 transition-colors"
              >
                <div className="w-10 h-10 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center shrink-0">
                  <val.icon className="w-5 h-5 text-[var(--brand-primary)]" />
                </div>
                <div>
                  <h4 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>{val.title}</h4>
                  <p className="text-xs text-gray-500 dark:text-zinc-400 leading-relaxed">{val.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ═══════ Timeline ═══════ */}
      <section className="py-12 md:py-16 bg-gray-50 dark:bg-gray-900/50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-10">
            <h2 className="text-2xl md:text-3xl text-gray-900 dark:text-white mb-2" style={{ fontWeight: 700 }}>
              Our Journey
            </h2>
            <p className="text-gray-600 dark:text-zinc-400 max-w-xl mx-auto">
              Key milestones in our growth story.
            </p>
          </div>

          <div className="max-w-3xl mx-auto">
            <div className="relative">
              {/* Vertical line */}
              <div className="absolute left-[23px] md:left-1/2 md:-translate-x-px top-0 bottom-0 w-0.5 bg-gray-200 dark:bg-zinc-800" />

              <div className="space-y-8">
                {milestones.map((m, idx) => (
                  <div key={m.year} className={`relative flex gap-6 md:gap-0 ${idx % 2 === 0 ? "md:flex-row" : "md:flex-row-reverse"}`}>
                    {/* Content */}
                    <div className={`flex-1 md:w-1/2 ${idx % 2 === 0 ? "md:pr-10 md:text-right" : "md:pl-10"}`}>
                      <div className="bg-white dark:bg-gray-950 rounded-xl border border-gray-200 dark:border-zinc-800 p-5">
                        <span className="text-xs text-[var(--brand-primary)]" style={{ fontWeight: 600 }}>{m.year}</span>
                        <h4 className="text-sm text-gray-900 dark:text-white mt-1 mb-1" style={{ fontWeight: 600 }}>{m.title}</h4>
                        <p className="text-xs text-gray-500 dark:text-zinc-400 leading-relaxed">{m.desc}</p>
                      </div>
                    </div>

                    {/* Dot */}
                    <div className="absolute left-[16px] md:left-1/2 md:-translate-x-1/2 top-5 w-[15px] h-[15px] rounded-full bg-[var(--brand-primary)] border-[3px] border-white dark:border-gray-950 ring-2 ring-[var(--brand-primary)]/30 z-10" />

                    {/* Spacer */}
                    <div className="hidden md:block md:w-1/2" />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ═══════ Meet Our Team (Preview) ═══════ */}
      <section className="py-12 md:py-16 bg-white dark:bg-gray-950">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid md:grid-cols-2 gap-10 items-center">
            <div className="rounded-2xl overflow-hidden">
              <ImageWithFallback
                src={careImage}
                alt="Patient care"
                className="w-full h-[340px] object-cover rounded-2xl"
              />
            </div>
            <div>
              <Badge className="bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] border-[var(--brand-primary)]/20 mb-3">Our Team</Badge>
              <h2 className="text-2xl md:text-3xl text-gray-900 dark:text-white mb-3" style={{ fontWeight: 700 }}>
                Expert Doctors You Can Trust
              </h2>
              <p className="text-gray-600 dark:text-zinc-400 leading-relaxed mb-5">
                Our team of board-certified specialists brings decades of combined experience across multiple medical disciplines. Each doctor is carefully selected for their expertise, bedside manner, and commitment to patient care.
              </p>

              {/* Doctor avatars preview */}
              <div className="flex items-center gap-3 mb-5">
                <div className="flex -space-x-2">
                  {doctors.slice(0, 5).map((doc) => (
                    <Avatar key={doc.id} className="w-9 h-9 border-2 border-white dark:border-gray-950">
                      <AvatarFallback className="text-white text-[0.625rem]" style={{ backgroundColor: "var(--brand-primary)", fontWeight: 600 }}>
                        {doc.avatar}
                      </AvatarFallback>
                    </Avatar>
                  ))}
                </div>
                <span className="text-sm text-gray-600 dark:text-zinc-400">
                  {doctors.length}+ specialists across 6 departments
                </span>
              </div>

              <div className="space-y-2 mb-6">
                {["Board-certified specialists with proven track records", "Continuous medical education and training", "Patient-first approach with personalized care plans"].map((item) => (
                  <div key={item} className="flex items-center gap-2">
                    <CheckCircle className="w-4 h-4 text-[var(--brand-primary)] shrink-0" />
                    <span className="text-sm text-gray-600 dark:text-zinc-400">{item}</span>
                  </div>
                ))}
              </div>

              <Button
                className="bg-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/90 text-white"
                onClick={() => router.push("/doctors")}
              >
                Meet All Our Doctors
                <ArrowRight className="w-4 h-4 ml-2" />
              </Button>
            </div>
          </div>
        </div>
      </section>

      {/* ═══════ CTA ═══════ */}
      <section className="py-12 md:py-16 bg-[var(--brand-primary)]">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <h2 className="text-2xl md:text-3xl text-white mb-3" style={{ fontWeight: 700 }}>
            Experience the Klinivate Difference
          </h2>
          <p className="text-white/80 mb-6">
            Join thousands of satisfied patients who trust us with their healthcare needs.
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
              onClick={() => router.push("/contact")}
            >
              Contact Us
              <ArrowRight className="w-4 h-4 ml-2" />
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}



