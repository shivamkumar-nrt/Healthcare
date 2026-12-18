"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  ArrowRight,
  Users,
  Shield,
  Star,
  Menu,
  X,
  Calendar,
  FileText,
  Brain,
  Stethoscope,
  Pill,
  UserCheck,
  BarChart3,
  Clock,
  Phone,
  Mail,
  MapPin,
  ChevronRight,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useTheme } from "@/contexts/ThemeContext";
import { formatPhoneForInput } from "@/lib/phone-format";

export default function Landing() {
  const router = useRouter();
  const { logoUrl, appName } = useTheme();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const handlePhoneInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    event.target.value = formatPhoneForInput(event.target.value);
  };

  return (
    <div className="min-h-screen bg-white dark:bg-black text-gray-900 dark:text-white">
      {/* Navigation */}
      <nav className="fixed top-0 left-0 right-0 z-50 bg-white/95 dark:bg-black/95 backdrop-blur-md border-b border-gray-200 dark:border-zinc-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-16">
            {/* Logo */}
            <div className="flex items-center gap-3">
              <img
                src={logoUrl}
                alt={appName}
                className="w-8 h-8 object-contain"
              />
              <span className="text-xl font-bold text-gray-900 dark:text-white">
                {appName}
              </span>
            </div>

            {/* Desktop Menu */}
            <div className="hidden md:flex items-center gap-8">
              <a
                href="#features"
                className="text-sm font-medium text-gray-600 dark:text-zinc-400 hover:text-[var(--brand-primary)] transition-colors"
              >
                Features
              </a>
              <a
                href="#how-it-works"
                className="text-sm font-medium text-gray-600 dark:text-zinc-400 hover:text-[var(--brand-primary)] transition-colors"
              >
                How It Works
              </a>
              <a
                href="#benefits"
                className="text-sm font-medium text-gray-600 dark:text-zinc-400 hover:text-[var(--brand-primary)] transition-colors"
              >
                Benefits
              </a>
              <a
                href="#pricing"
                className="text-sm font-medium text-gray-600 dark:text-zinc-400 hover:text-[var(--brand-primary)] transition-colors"
              >
                Pricing
              </a>
              <a
                href="#testimonials"
                className="text-sm font-medium text-gray-600 dark:text-zinc-400 hover:text-[var(--brand-primary)] transition-colors"
              >
                Testimonials
              </a>
              <Button
                onClick={() => router.push("/login")}
                variant="ghost"
                className="text-gray-900 dark:text-white hover:bg-gray-200 dark:hover:bg-zinc-800"
              >
                Login
              </Button>
              <Button
                onClick={() =>
                  document
                    .getElementById("contact")
                    ?.scrollIntoView({ behavior: "smooth" })
                }
                className="bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white"
              >
                Request Demo
              </Button>
            </div>

            {/* Mobile Menu Button */}
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setIsMenuOpen(!isMenuOpen)}
              className="md:hidden text-gray-900 dark:text-white"
            >
              {isMenuOpen ? (
                <X className="w-5 h-5" />
              ) : (
                <Menu className="w-5 h-5" />
              )}
            </Button>
          </div>

          {/* Mobile Menu */}
          {isMenuOpen && (
            <div className="md:hidden py-4 space-y-2 border-t border-gray-200 dark:border-zinc-800">
              <a
                href="#features"
                onClick={() => setIsMenuOpen(false)}
                className="block px-3 py-2 text-sm font-medium text-gray-600 dark:text-zinc-400 hover:bg-gray-100 dark:hover:bg-zinc-900 rounded-md"
              >
                Features
              </a>
              <a
                href="#how-it-works"
                onClick={() => setIsMenuOpen(false)}
                className="block px-3 py-2 text-sm font-medium text-gray-600 dark:text-zinc-400 hover:bg-gray-100 dark:hover:bg-zinc-900 rounded-md"
              >
                How It Works
              </a>
              <a
                href="#benefits"
                onClick={() => setIsMenuOpen(false)}
                className="block px-3 py-2 text-sm font-medium text-gray-600 dark:text-zinc-400 hover:bg-gray-100 dark:hover:bg-zinc-900 rounded-md"
              >
                Benefits
              </a>
              <a
                href="#pricing"
                onClick={() => setIsMenuOpen(false)}
                className="block px-3 py-2 text-sm font-medium text-gray-600 dark:text-zinc-400 hover:bg-gray-100 dark:hover:bg-zinc-900 rounded-md"
              >
                Pricing
              </a>
              <a
                href="#testimonials"
                onClick={() => setIsMenuOpen(false)}
                className="block px-3 py-2 text-sm font-medium text-gray-600 dark:text-zinc-400 hover:bg-gray-100 dark:hover:bg-zinc-900 rounded-md"
              >
                Testimonials
              </a>
              <Button
                onClick={() => router.push("/login")}
                variant="ghost"
                className="w-full justify-start text-gray-900 dark:text-white"
              >
                Login
              </Button>
              <Button
                onClick={() => {
                  setIsMenuOpen(false);
                  document
                    .getElementById("contact")
                    ?.scrollIntoView({ behavior: "smooth" });
                }}
                className="w-full bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white"
              >
                Request Demo
              </Button>
            </div>
          )}
        </div>
      </nav>

      {/* Hero Section */}
      <section className="pt-32 pb-20 px-4 sm:px-6 lg:px-8 bg-gradient-to-b from-white to-gray-50 dark:from-black dark:to-zinc-950">
        <div className="max-w-7xl mx-auto">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
            <div>
              <Badge className="mb-4 bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/20 border-0">
                <Sparkles className="w-3 h-3 mr-1" />
                AI-Powered Healthcare Management
              </Badge>
              <h1 className="text-4xl sm:text-5xl md:text-6xl font-bold mb-6 leading-tight">
                Transform Your
                <br />
                <span className="text-[var(--brand-primary)]">Hospital & Clinic</span>
                <br />
                Management
              </h1>
              <p className="text-lg sm:text-xl text-gray-600 dark:text-zinc-400 mb-8 leading-relaxed">
                Advanced hospital and clinic management system powered by AI
                prescription technology. Streamline patient care, appointments,
                medical records, and more with intelligent automation.
              </p>
              <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
                <Button
                  onClick={() => router.push("/onboarding/register")}
                  className="bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white px-8 py-6 text-lg font-semibold"
                >
                  Get Started Now
                  <ArrowRight className="ml-2 w-5 h-5" />
                </Button>
                <Button
                  onClick={() =>
                    document
                      .getElementById("contact")
                      ?.scrollIntoView({ behavior: "smooth" })
                  }
                  variant="outline"
                  className="border-gray-300 dark:border-zinc-700 px-8 py-6 text-lg font-semibold"
                >
                  Request a Demo
                </Button>
              </div>
              <div className="mt-8 flex flex-wrap items-center gap-6">
                <div className="flex items-center gap-2">
                  <Check className="w-5 h-5 text-green-500" />
                  <span className="text-sm text-gray-600 dark:text-zinc-400">
                    HIPAA Compliant
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Check className="w-5 h-5 text-green-500" />
                  <span className="text-sm text-gray-600 dark:text-zinc-400">
                    Cloud-Based
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Check className="w-5 h-5 text-green-500" />
                  <span className="text-sm text-gray-600 dark:text-zinc-400">
                    24/7 Support
                  </span>
                </div>
              </div>
            </div>
            <div className="relative">
              <div className="bg-gradient-to-br from-[var(--brand-primary)]/10 to-purple-500/10 rounded-2xl p-8">
                <div className="bg-white dark:bg-zinc-900 rounded-xl border border-gray-200 dark:border-zinc-800 p-6 shadow-xl">
                  <div className="flex items-center gap-3 mb-4">
                    <div className="w-12 h-12 rounded-full bg-[var(--brand-primary)]/10 flex items-center justify-center">
                      <Brain className="w-6 h-6 text-[var(--brand-primary)]" />
                    </div>
                    <div>
                      <h3 className="font-semibold text-gray-900 dark:text-white">
                        AI Prescription
                      </h3>
                      <p className="text-xs text-gray-600 dark:text-zinc-400">
                        Intelligent recommendations
                      </p>
                    </div>
                  </div>
                  <div className="space-y-3">
                    <div className="bg-gray-50 dark:bg-black rounded-lg p-3 border border-gray-200 dark:border-zinc-800">
                      <p className="text-xs text-gray-600 dark:text-zinc-400 mb-1">
                        Patient: John Doe
                      </p>
                      <p className="text-sm font-medium text-gray-900 dark:text-white">
                        Diagnosis: Common Cold
                      </p>
                    </div>
                    <div className="bg-[var(--brand-primary)]/5 rounded-lg p-3 border border-[var(--brand-primary)]/20">
                      <p className="text-xs text-[var(--brand-primary)] mb-2 flex items-center gap-1">
                        <Sparkles className="w-3 h-3" />
                        AI Recommended Prescription
                      </p>
                      <ul className="space-y-1 text-xs text-gray-700 dark:text-zinc-300">
                        <li>• Paracetamol 500mg - 3x daily</li>
                        <li>• Vitamin C 1000mg - 1x daily</li>
                        <li>• Rest and hydration</li>
                      </ul>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Features Section */}
      <section
        id="features"
        className="py-20 px-4 sm:px-6 lg:px-8 bg-white dark:bg-black"
      >
        <div className="max-w-7xl mx-auto">
          <div className="text-center mb-16">
            <h2 className="text-3xl sm:text-4xl font-bold mb-4">
              Comprehensive Healthcare Solutions
            </h2>
            <p className="text-lg text-gray-600 dark:text-zinc-400 max-w-2xl mx-auto">
              Everything you need to manage your hospital or clinic efficiently
              with cutting-edge technology.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
            {/* Feature 1 - AI Prescription */}
            <Card className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800 hover:border-[var(--brand-primary)] transition-colors">
              <CardHeader>
                <div className="w-12 h-12 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center mb-3">
                  <Brain className="w-6 h-6 text-[var(--brand-primary)]" />
                </div>
                <CardTitle className="text-gray-900 dark:text-white">
                  AI-Powered Prescriptions
                </CardTitle>
                <CardDescription className="text-gray-600 dark:text-zinc-400">
                  Intelligent prescription recommendations based on patient
                  history, symptoms, and medical data.
                </CardDescription>
              </CardHeader>
            </Card>

            {/* Feature 2 - Patient Management */}
            <Card className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800 hover:border-[var(--brand-primary)] transition-colors">
              <CardHeader>
                <div className="w-12 h-12 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center mb-3">
                  <Users className="w-6 h-6 text-[var(--brand-primary)]" />
                </div>
                <CardTitle className="text-gray-900 dark:text-white">
                  Patient Management
                </CardTitle>
                <CardDescription className="text-gray-600 dark:text-zinc-400">
                  Complete patient records, history tracking, and digital health
                  records in one place.
                </CardDescription>
              </CardHeader>
            </Card>

            {/* Feature 3 - Appointment Scheduling */}
            <Card className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800 hover:border-[var(--brand-primary)] transition-colors">
              <CardHeader>
                <div className="w-12 h-12 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center mb-3">
                  <Calendar className="w-6 h-6 text-[var(--brand-primary)]" />
                </div>
                <CardTitle className="text-gray-900 dark:text-white">
                  Smart Scheduling
                </CardTitle>
                <CardDescription className="text-gray-600 dark:text-zinc-400">
                  Automated appointment scheduling with SMS/email reminders and
                  calendar sync.
                </CardDescription>
              </CardHeader>
            </Card>

            {/* Feature 4 - Medical Records */}
            <Card className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800 hover:border-[var(--brand-primary)] transition-colors">
              <CardHeader>
                <div className="w-12 h-12 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center mb-3">
                  <FileText className="w-6 h-6 text-[var(--brand-primary)]" />
                </div>
                <CardTitle className="text-gray-900 dark:text-white">
                  Digital Medical Records
                </CardTitle>
                <CardDescription className="text-gray-600 dark:text-zinc-400">
                  Secure, searchable, and easily accessible electronic health
                  records (EHR).
                </CardDescription>
              </CardHeader>
            </Card>

            {/* Feature 5 - Inventory Management */}
            <Card className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800 hover:border-[var(--brand-primary)] transition-colors">
              <CardHeader>
                <div className="w-12 h-12 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center mb-3">
                  <Pill className="w-6 h-6 text-[var(--brand-primary)]" />
                </div>
                <CardTitle className="text-gray-900 dark:text-white">
                  Pharmacy & Inventory
                </CardTitle>
                <CardDescription className="text-gray-600 dark:text-zinc-400">
                  Track medicines, supplies, and equipment with automated
                  reorder alerts.
                </CardDescription>
              </CardHeader>
            </Card>

            {/* Feature 6 - Analytics */}
            <Card className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800 hover:border-[var(--brand-primary)] transition-colors">
              <CardHeader>
                <div className="w-12 h-12 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center mb-3">
                  <BarChart3 className="w-6 h-6 text-[var(--brand-primary)]" />
                </div>
                <CardTitle className="text-gray-900 dark:text-white">
                  Analytics & Reports
                </CardTitle>
                <CardDescription className="text-gray-600 dark:text-zinc-400">
                  Comprehensive insights on patient flow, revenue, and
                  operational efficiency.
                </CardDescription>
              </CardHeader>
            </Card>
          </div>
        </div>
      </section>

      {/* How It Works Section */}
      <section
        id="how-it-works"
        className="py-20 px-4 sm:px-6 lg:px-8 bg-gray-50 dark:bg-zinc-950"
      >
        <div className="max-w-7xl mx-auto">
          <div className="text-center mb-16">
            <h2 className="text-3xl sm:text-4xl font-bold mb-4">
              How {appName} Works
            </h2>
            <p className="text-lg text-gray-600 dark:text-zinc-400 max-w-2xl mx-auto">
              Simple, streamlined workflow designed for healthcare professionals
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-8">
            {/* Step 1 */}
            <div className="relative">
              <div className="bg-white dark:bg-black border border-gray-200 dark:border-zinc-800 rounded-lg p-6 text-center">
                <div className="w-16 h-16 rounded-full bg-[var(--brand-primary)] text-white flex items-center justify-center text-2xl font-bold mx-auto mb-4">
                  1
                </div>
                <h3 className="text-lg font-semibold mb-2 text-gray-900 dark:text-white">
                  Patient Registration
                </h3>
                <p className="text-sm text-gray-600 dark:text-zinc-400">
                  Register patients with complete demographic and medical
                  history
                </p>
              </div>
              <ChevronRight className="hidden md:block absolute top-1/2 -right-4 -translate-y-1/2 w-8 h-8 text-[var(--brand-primary)]" />
            </div>

            {/* Step 2 */}
            <div className="relative">
              <div className="bg-white dark:bg-black border border-gray-200 dark:border-zinc-800 rounded-lg p-6 text-center">
                <div className="w-16 h-16 rounded-full bg-[var(--brand-primary)] text-white flex items-center justify-center text-2xl font-bold mx-auto mb-4">
                  2
                </div>
                <h3 className="text-lg font-semibold mb-2 text-gray-900 dark:text-white">
                  Consultation
                </h3>
                <p className="text-sm text-gray-600 dark:text-zinc-400">
                  Record symptoms, vitals, and diagnosis during patient visit
                </p>
              </div>
              <ChevronRight className="hidden md:block absolute top-1/2 -right-4 -translate-y-1/2 w-8 h-8 text-[var(--brand-primary)]" />
            </div>

            {/* Step 3 */}
            <div className="relative">
              <div className="bg-white dark:bg-black border border-gray-200 dark:border-zinc-800 rounded-lg p-6 text-center">
                <div className="w-16 h-16 rounded-full bg-[var(--brand-primary)] text-white flex items-center justify-center text-2xl font-bold mx-auto mb-4">
                  3
                </div>
                <h3 className="text-lg font-semibold mb-2 text-gray-900 dark:text-white">
                  AI Prescription
                </h3>
                <p className="text-sm text-gray-600 dark:text-zinc-400">
                  Get intelligent prescription recommendations from AI
                </p>
              </div>
              <ChevronRight className="hidden md:block absolute top-1/2 -right-4 -translate-y-1/2 w-8 h-8 text-[var(--brand-primary)]" />
            </div>

            {/* Step 4 */}
            <div>
              <div className="bg-white dark:bg-black border border-gray-200 dark:border-zinc-800 rounded-lg p-6 text-center">
                <div className="w-16 h-16 rounded-full bg-[var(--brand-primary)] text-white flex items-center justify-center text-2xl font-bold mx-auto mb-4">
                  4
                </div>
                <h3 className="text-lg font-semibold mb-2 text-gray-900 dark:text-white">
                  Treatment & Follow-up
                </h3>
                <p className="text-sm text-gray-600 dark:text-zinc-400">
                  Track treatment progress and schedule follow-up appointments
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Benefits Section */}
      <section
        id="benefits"
        className="py-20 px-4 sm:px-6 lg:px-8 bg-white dark:bg-black"
      >
        <div className="max-w-7xl mx-auto">
          <div className="text-center mb-16">
            <h2 className="text-3xl sm:text-4xl font-bold mb-4">
              Why Choose {appName}?
            </h2>
            <p className="text-lg text-gray-600 dark:text-zinc-400 max-w-2xl mx-auto">
              Transforming healthcare delivery with technology
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-12 items-center">
            <div>
              <div className="space-y-6">
                <div className="flex gap-4">
                  <div className="w-12 h-12 rounded-lg bg-green-100 dark:bg-green-950/30 flex items-center justify-center flex-shrink-0">
                    <Clock className="w-6 h-6 text-green-600 dark:text-green-400" />
                  </div>
                  <div>
                    <h3 className="text-lg font-semibold mb-2 text-gray-900 dark:text-white">
                      Save Time
                    </h3>
                    <p className="text-gray-600 dark:text-zinc-400">
                      Reduce administrative work by 60% with automated workflows
                      and AI assistance
                    </p>
                  </div>
                </div>

                <div className="flex gap-4">
                  <div className="w-12 h-12 rounded-lg bg-blue-100 dark:bg-blue-950/30 flex items-center justify-center flex-shrink-0">
                    <Shield className="w-6 h-6 text-blue-600 dark:text-blue-400" />
                  </div>
                  <div>
                    <h3 className="text-lg font-semibold mb-2 text-gray-900 dark:text-white">
                      Secure & Compliant
                    </h3>
                    <p className="text-gray-600 dark:text-zinc-400">
                      HIPAA compliant with end-to-end encryption and role-based
                      access control
                    </p>
                  </div>
                </div>

                <div className="flex gap-4">
                  <div className="w-12 h-12 rounded-lg bg-purple-100 dark:bg-purple-950/30 flex items-center justify-center flex-shrink-0">
                    <Sparkles className="w-6 h-6 text-purple-600 dark:text-purple-400" />
                  </div>
                  <div>
                    <h3 className="text-lg font-semibold mb-2 text-gray-900 dark:text-white">
                      AI-Powered Insights
                    </h3>
                    <p className="text-gray-600 dark:text-zinc-400">
                      &quot;I&apos;ve balanced my health and my professional
                      life thanks to this system. The AI prescriptions are a
                      game-changer!&quot;
                    </p>
                  </div>
                </div>

                <div className="flex gap-4">
                  <div className="w-12 h-12 rounded-lg bg-orange-100 dark:bg-orange-950/30 flex items-center justify-center flex-shrink-0">
                    <UserCheck className="w-6 h-6 text-orange-600 dark:text-orange-400" />
                  </div>
                  <div>
                    <h3 className="text-lg font-semibold mb-2 text-gray-900 dark:text-white">
                      Improve Patient Care
                    </h3>
                    <p className="text-gray-600 dark:text-zinc-400">
                      &quot;It&apos;s about providing the best patient
                      experience possible. With Klinivate, we can focus on care
                      while the AI handles the complexity.&quot;
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="bg-gradient-to-br from-[var(--brand-primary)]/10 to-purple-500/10 rounded-2xl p-8">
              <div className="space-y-6">
                <div className="bg-white dark:bg-zinc-900 rounded-xl border border-gray-200 dark:border-zinc-800 p-6">
                  <div className="flex items-center justify-between mb-4">
                    <h4 className="font-semibold text-gray-900 dark:text-white">
                      Patient Satisfaction
                    </h4>
                    <Badge className="bg-green-100 text-green-800 dark:bg-green-950/30 dark:text-green-400 border-0">
                      +45%
                    </Badge>
                  </div>
                  <div className="w-full bg-gray-200 dark:bg-zinc-800 rounded-full h-3">
                    <div
                      className="bg-green-500 h-3 rounded-full"
                      style={{ width: "95%" }}
                    ></div>
                  </div>
                </div>

                <div className="bg-white dark:bg-zinc-900 rounded-xl border border-gray-200 dark:border-zinc-800 p-6">
                  <div className="flex items-center justify-between mb-4">
                    <h4 className="font-semibold text-gray-900 dark:text-white">
                      Operational Efficiency
                    </h4>
                    <Badge className="bg-blue-100 text-blue-800 dark:bg-blue-950/30 dark:text-blue-400 border-0">
                      +60%
                    </Badge>
                  </div>
                  <div className="w-full bg-gray-200 dark:bg-zinc-800 rounded-full h-3">
                    <div
                      className="bg-blue-500 h-3 rounded-full"
                      style={{ width: "88%" }}
                    ></div>
                  </div>
                </div>

                <div className="bg-white dark:bg-zinc-900 rounded-xl border border-gray-200 dark:border-zinc-800 p-6">
                  <div className="flex items-center justify-between mb-4">
                    <h4 className="font-semibold text-gray-900 dark:text-white">
                      Revenue Growth
                    </h4>
                    <Badge className="bg-purple-100 text-purple-800 dark:bg-purple-950/30 dark:text-purple-400 border-0">
                      +35%
                    </Badge>
                  </div>
                  <div className="w-full bg-gray-200 dark:bg-zinc-800 rounded-full h-3">
                    <div
                      className="bg-purple-500 h-3 rounded-full"
                      style={{ width: "82%" }}
                    ></div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Pricing Section */}
      <section
        id="pricing"
        className="py-20 px-4 sm:px-6 lg:px-8 bg-gray-50 dark:bg-zinc-950"
      >
        <div className="max-w-7xl mx-auto">
          <div className="text-center mb-16">
            <h2 className="text-3xl sm:text-4xl font-bold mb-4">
              Flexible Pricing for Every Practice
            </h2>
            <p className="text-lg text-gray-600 dark:text-zinc-400 max-w-2xl mx-auto">
              From small clinics to large hospitals - we have a plan that fits
              your needs
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8 max-w-5xl mx-auto">
            {/* Starter Plan */}
            <Card className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800 hover:border-[var(--brand-primary)] transition-colors">
              <CardHeader>
                <CardTitle className="text-gray-900 dark:text-white">
                  Clinic
                </CardTitle>
                <CardDescription className="text-gray-600 dark:text-zinc-400">
                  Perfect for small clinics
                </CardDescription>
                <div className="mt-4">
                  <span className="text-4xl font-bold text-gray-900 dark:text-white">
                    $199
                  </span>
                  <span className="text-gray-600 dark:text-zinc-400">
                    /month
                  </span>
                </div>
              </CardHeader>
              <CardContent>
                <ul className="space-y-3 mb-6">
                  <li className="flex items-start gap-2">
                    <Check className="w-5 h-5 text-[var(--brand-primary)] flex-shrink-0 mt-0.5" />
                    <span className="text-sm text-gray-600 dark:text-zinc-400">
                      Up to 3 doctors
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-5 h-5 text-[var(--brand-primary)] flex-shrink-0 mt-0.5" />
                    <span className="text-sm text-gray-600 dark:text-zinc-400">
                      500 patients/month
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-5 h-5 text-[var(--brand-primary)] flex-shrink-0 mt-0.5" />
                    <span className="text-sm text-gray-600 dark:text-zinc-400">
                      AI Prescription Assistant
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-5 h-5 text-[var(--brand-primary)] flex-shrink-0 mt-0.5" />
                    <span className="text-sm text-gray-600 dark:text-zinc-400">
                      Digital Medical Records
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-5 h-5 text-[var(--brand-primary)] flex-shrink-0 mt-0.5" />
                    <span className="text-sm text-gray-600 dark:text-zinc-400">
                      Appointment Scheduling
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-5 h-5 text-[var(--brand-primary)] flex-shrink-0 mt-0.5" />
                    <span className="text-sm text-gray-600 dark:text-zinc-400">
                      Email Support
                    </span>
                  </li>
                </ul>
                <Button
                  onClick={() =>
                    document
                      .getElementById("contact")
                      ?.scrollIntoView({ behavior: "smooth" })
                  }
                  className="w-full bg-gray-900 dark:bg-white text-white dark:text-black hover:bg-gray-700 dark:hover:bg-gray-200"
                >
                  Get Started
                </Button>
              </CardContent>
            </Card>

            {/* Professional Plan - Most Popular */}
            <Card className="bg-white dark:bg-zinc-900 border-[var(--brand-primary)] ring-2 ring-[var(--brand-primary)] relative scale-105">
              <div className="absolute -top-4 left-1/2 -translate-x-1/2">
                <Badge className="bg-[var(--brand-primary)] text-white hover:bg-[var(--brand-primary-hover)]">
                  <Star className="w-3 h-3 mr-1" />
                  Most Popular
                </Badge>
              </div>
              <CardHeader>
                <CardTitle className="text-gray-900 dark:text-white">
                  Multi-Specialty
                </CardTitle>
                <CardDescription className="text-gray-600 dark:text-zinc-400">
                  For growing practices
                </CardDescription>
                <div className="mt-4">
                  <span className="text-4xl font-bold text-gray-900 dark:text-white">
                    $499
                  </span>
                  <span className="text-gray-600 dark:text-zinc-400">
                    /month
                  </span>
                </div>
              </CardHeader>
              <CardContent>
                <ul className="space-y-3 mb-6">
                  <li className="flex items-start gap-2">
                    <Check className="w-5 h-5 text-[var(--brand-primary)] flex-shrink-0 mt-0.5" />
                    <span className="text-sm text-gray-600 dark:text-zinc-400">
                      Up to 15 doctors
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-5 h-5 text-[var(--brand-primary)] flex-shrink-0 mt-0.5" />
                    <span className="text-sm text-gray-600 dark:text-zinc-400">
                      Unlimited patients
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-5 h-5 text-[var(--brand-primary)] flex-shrink-0 mt-0.5" />
                    <span className="text-sm text-gray-600 dark:text-zinc-400">
                      Advanced AI Prescription
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-5 h-5 text-[var(--brand-primary)] flex-shrink-0 mt-0.5" />
                    <span className="text-sm text-gray-600 dark:text-zinc-400">
                      Pharmacy & Inventory
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-5 h-5 text-[var(--brand-primary)] flex-shrink-0 mt-0.5" />
                    <span className="text-sm text-gray-600 dark:text-zinc-400">
                      Analytics & Reports
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-5 h-5 text-[var(--brand-primary)] flex-shrink-0 mt-0.5" />
                    <span className="text-sm text-gray-600 dark:text-zinc-400">
                      Priority Support 24/7
                    </span>
                  </li>
                </ul>
                <Button
                  onClick={() =>
                    document
                      .getElementById("contact")
                      ?.scrollIntoView({ behavior: "smooth" })
                  }
                  className="w-full bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white"
                >
                  Get Started
                </Button>
              </CardContent>
            </Card>

            {/* Enterprise Plan */}
            <Card className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800 hover:border-[var(--brand-primary)] transition-colors">
              <CardHeader>
                <CardTitle className="text-gray-900 dark:text-white">
                  Hospital
                </CardTitle>
                <CardDescription className="text-gray-600 dark:text-zinc-400">
                  For large hospitals
                </CardDescription>
                <div className="mt-4">
                  <span className="text-4xl font-bold text-gray-900 dark:text-white">
                    Custom
                  </span>
                  <span className="text-gray-600 dark:text-zinc-400">
                    {" "}
                    pricing
                  </span>
                </div>
              </CardHeader>
              <CardContent>
                <ul className="space-y-3 mb-6">
                  <li className="flex items-start gap-2">
                    <Check className="w-5 h-5 text-[var(--brand-primary)] flex-shrink-0 mt-0.5" />
                    <span className="text-sm text-gray-600 dark:text-zinc-400">
                      Unlimited doctors
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-5 h-5 text-[var(--brand-primary)] flex-shrink-0 mt-0.5" />
                    <span className="text-sm text-gray-600 dark:text-zinc-400">
                      Multi-facility support
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-5 h-5 text-[var(--brand-primary)] flex-shrink-0 mt-0.5" />
                    <span className="text-sm text-gray-600 dark:text-zinc-400">
                      Custom AI training
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-5 h-5 text-[var(--brand-primary)] flex-shrink-0 mt-0.5" />
                    <span className="text-sm text-gray-600 dark:text-zinc-400">
                      Dedicated account manager
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-5 h-5 text-[var(--brand-primary)] flex-shrink-0 mt-0.5" />
                    <span className="text-sm text-gray-600 dark:text-zinc-400">
                      Custom integrations
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-5 h-5 text-[var(--brand-primary)] flex-shrink-0 mt-0.5" />
                    <span className="text-sm text-gray-600 dark:text-zinc-400">
                      White-label option
                    </span>
                  </li>
                </ul>
                <Button
                  onClick={() =>
                    document
                      .getElementById("contact")
                      ?.scrollIntoView({ behavior: "smooth" })
                  }
                  className="w-full bg-gray-900 dark:bg-white text-white dark:text-black hover:bg-gray-700 dark:hover:bg-gray-200"
                >
                  Contact Sales
                </Button>
              </CardContent>
            </Card>
          </div>
        </div>
      </section>

      {/* Testimonials Section */}
      <section
        id="testimonials"
        className="py-20 px-4 sm:px-6 lg:px-8 bg-white dark:bg-black"
      >
        <div className="max-w-7xl mx-auto">
          <div className="text-center mb-16">
            <h2 className="text-3xl sm:text-4xl font-bold mb-4">
              Trusted by Healthcare Professionals
            </h2>
            <p className="text-lg text-gray-600 dark:text-zinc-400 max-w-2xl mx-auto">
              See what doctors and clinic managers are saying about Klinivate
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            {/* Testimonial 1 */}
            <Card className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800">
              <CardContent className="pt-6">
                <div className="flex gap-1 mb-4">
                  {[...Array(5)].map((_, i) => (
                    <Star
                      key={i}
                      className="w-4 h-4 fill-yellow-400 text-yellow-400"
                    />
                  ))}
                </div>
                <p className="text-gray-600 dark:text-zinc-400 mb-6">
                  &quot;Klinivate&apos;s AI prescription feature has
                  revolutionized our workflow. We save at least 2 hours every
                  day on administrative tasks. The system is intuitive and our
                  staff adapted quickly.&quot;
                </p>
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-full bg-[var(--brand-primary)]/10 flex items-center justify-center">
                    <Stethoscope className="w-6 h-6 text-[var(--brand-primary)]" />
                  </div>
                  <div>
                    <p className="font-semibold text-gray-900 dark:text-white">
                      Dr. Sarah Johnson
                    </p>
                    <p className="text-sm text-gray-600 dark:text-zinc-400">
                      City General Hospital
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Testimonial 2 */}
            <Card className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800">
              <CardContent className="pt-6">
                <div className="flex gap-1 mb-4">
                  {[...Array(5)].map((_, i) => (
                    <Star
                      key={i}
                      className="w-4 h-4 fill-yellow-400 text-yellow-400"
                    />
                  ))}
                </div>
                <p className="text-gray-600 dark:text-zinc-400 mb-6">
                  &quot;The patient management is very easy to use, and our
                  clinic&apos;s revenue has grown by 35% since we started using
                  Klinivate.&quot;
                </p>
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-full bg-[var(--brand-primary)]/10 flex items-center justify-center">
                    <Stethoscope className="w-6 h-6 text-[var(--brand-primary)]" />
                  </div>
                  <div>
                    <p className="font-semibold text-gray-900 dark:text-white">
                      Dr. Michael Chen
                    </p>
                    <p className="text-sm text-gray-600 dark:text-zinc-400">
                      Wellness Clinic Network
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Testimonial 3 */}
            <Card className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800">
              <CardContent className="pt-6">
                <div className="flex gap-1 mb-4">
                  {[...Array(5)].map((_, i) => (
                    <Star
                      key={i}
                      className="w-4 h-4 fill-yellow-400 text-yellow-400"
                    />
                  ))}
                </div>
                <p className="text-gray-600 dark:text-zinc-400 mb-6">
                  &quot;As a hospital administrator, the analytics dashboard
                  gives me real-time insights into operations. The ROI has been
                  phenomenal - we&apos;ve improved efficiency by 60%.&quot;
                </p>
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-full bg-[var(--brand-primary)]/10 flex items-center justify-center">
                    <UserCheck className="w-6 h-6 text-[var(--brand-primary)]" />
                  </div>
                  <div>
                    <p className="font-semibold text-gray-900 dark:text-white">
                      Emily Rodriguez
                    </p>
                    <p className="text-sm text-gray-600 dark:text-zinc-400">
                      Healthcare Admin, MedCenter
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      </section>

      {/* FAQ Section */}
      <section className="py-20 px-4 sm:px-6 lg:px-8 bg-gray-50 dark:bg-zinc-950">
        <div className="max-w-4xl mx-auto">
          <div className="text-center mb-16">
            <h2 className="text-3xl sm:text-4xl font-bold mb-4">
              Frequently Asked Questions
            </h2>
            <p className="text-lg text-gray-600 dark:text-zinc-400">
              Got questions? We&apos;ve got answers
            </p>
          </div>

          <div className="space-y-4">
            <Card className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800">
              <CardHeader>
                <CardTitle className="text-lg text-gray-900 dark:text-white">
                  How does the AI prescription system work?
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-gray-600 dark:text-zinc-400">
                  &quot;The best EHR system I&apos;ve ever used. It&apos;s fast,
                  secure, and the AI assistant is incredibly helpful for
                  prescriptions.&quot; Our AI analyzes patient history,
                  symptoms, vitals, and medical data to suggest appropriate
                  prescriptions. It&apos;s trained on millions of medical
                  records and continuously learns. Doctors review and approve
                  all recommendations.
                </p>
              </CardContent>
            </Card>

            <Card className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800">
              <CardHeader>
                <CardTitle className="text-lg text-gray-900 dark:text-white">
                  Is patient data secure and HIPAA compliant?
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-gray-600 dark:text-zinc-400">
                  Yes, absolutely. We use end-to-end encryption, regular
                  security audits, and are fully HIPAA compliant. Your patient
                  data is stored in secure, redundant servers with automatic
                  backups.
                </p>
              </CardContent>
            </Card>

            <Card className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800">
              <CardHeader>
                <CardTitle className="text-lg text-gray-900 dark:text-white">
                  Can I import existing patient records?
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-gray-600 dark:text-zinc-400">
                  Yes, we provide data migration services. Our team will help
                  you import existing records from spreadsheets, other systems,
                  or paper records. The process is smooth and secure.
                </p>
              </CardContent>
            </Card>

            <Card className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800">
              <CardHeader>
                <CardTitle className="text-lg text-gray-900 dark:text-white">
                  What kind of support do you offer?
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-gray-600 dark:text-zinc-400">
                  We offer email support for all plans, with 24/7 priority
                  support for Multi-Specialty and Hospital plans. Enterprise
                  customers get a dedicated account manager and phone support.
                </p>
              </CardContent>
            </Card>

            <Card className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800">
              <CardHeader>
                <CardTitle className="text-lg text-gray-900 dark:text-white">
                  Can I try before committing to a plan?
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-gray-600 dark:text-zinc-400">
                  Yes! We offer personalized demos for all interested healthcare
                  facilities. Contact us to schedule a demo where we&apos;ll walk you
                  through all features and answer your specific questions.
                </p>
              </CardContent>
            </Card>
          </div>
        </div>
      </section>

      {/* Contact/Demo Section */}
      <section
        id="contact"
        className="py-20 px-4 sm:px-6 lg:px-8 bg-white dark:bg-black"
      >
        <div className="max-w-7xl mx-auto">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
            {/* Left side - Info */}
            <div>
              <h2 className="text-3xl sm:text-4xl font-bold mb-4">
                Ready to Transform Your Practice?
              </h2>
              <p className="text-lg text-gray-600 dark:text-zinc-400 mb-8">
                Schedule a personalized demo and see how Klinivate can help your
                hospital or clinic deliver better patient care.
              </p>

              <div className="space-y-4">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center flex-shrink-0">
                    <Phone className="w-5 h-5 text-[var(--brand-primary)]" />
                  </div>
                  <div>
                    <p className="font-semibold text-gray-900 dark:text-white">
                      Phone
                    </p>
                    <p className="text-gray-600 dark:text-zinc-400">
                      +1 (555) 123-4567
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center flex-shrink-0">
                    <Mail className="w-5 h-5 text-[var(--brand-primary)]" />
                  </div>
                  <div>
                    <p className="font-semibold text-gray-900 dark:text-white">
                      Email
                    </p>
                    <p className="text-gray-600 dark:text-zinc-400">
                      sales@klinivate.com
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center flex-shrink-0">
                    <MapPin className="w-5 h-5 text-[var(--brand-primary)]" />
                  </div>
                  <div>
                    <p className="font-semibold text-gray-900 dark:text-white">
                      Office
                    </p>
                    <p className="text-gray-600 dark:text-zinc-400">
                      123 Healthcare Avenue
                      <br />
                      Medical District, CA 90210
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Right side - Form */}
            <Card className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800">
              <CardHeader>
                <CardTitle className="text-gray-900 dark:text-white">
                  Request a Demo
                </CardTitle>
                <CardDescription className="text-gray-600 dark:text-zinc-400">
                  Fill out the form and we&apos;ll get back to you within 24 hours
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form
                  className="space-y-4"
                  onSubmit={(e) => e.preventDefault()}
                >
                  <div>
                    <Label
                      htmlFor="contact-name"
                      className="text-gray-900 dark:text-white"
                    >
                      Full Name *
                    </Label>
                    <Input
                      id="contact-name"
                      placeholder="Dr. John Doe"
                      className="mt-1.5 bg-white dark:bg-zinc-900 border-gray-300 dark:border-zinc-800"
                      required
                    />
                  </div>

                  <div>
                    <Label
                      htmlFor="contact-email"
                      className="text-gray-900 dark:text-white"
                    >
                      Email Address *
                    </Label>
                    <Input
                      id="contact-email"
                      type="email"
                      placeholder="john@hospital.com"
                      className="mt-1.5 bg-white dark:bg-zinc-900 border-gray-300 dark:border-zinc-800"
                      required
                    />
                  </div>

                  <div>
                    <Label
                      htmlFor="contact-phone"
                      className="text-gray-900 dark:text-white"
                    >
                      Phone Number
                    </Label>
                    <Input
                      id="contact-phone"
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      placeholder="+1 (555) 000-0000"
                      onChange={handlePhoneInputChange}
                      className="mt-1.5 bg-white dark:bg-zinc-900 border-gray-300 dark:border-zinc-800"
                    />
                  </div>

                  <div>
                    <Label
                      htmlFor="contact-facility"
                      className="text-gray-900 dark:text-white"
                    >
                      Facility Name *
                    </Label>
                    <Input
                      id="contact-facility"
                      placeholder="City General Hospital"
                      className="mt-1.5 bg-white dark:bg-zinc-900 border-gray-300 dark:border-zinc-800"
                      required
                    />
                  </div>

                  <div>
                    <Label
                      htmlFor="contact-message"
                      className="text-gray-900 dark:text-white"
                    >
                      Message
                    </Label>
                    <Input
                      id="contact-message"
                      placeholder="Tell us about your requirements..."
                      className="mt-1.5 bg-white dark:bg-zinc-900 border-gray-300 dark:border-zinc-800"
                    />
                  </div>

                  <Button
                    type="submit"
                    className="w-full bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white py-6 text-lg font-semibold"
                    onClick={() => router.push("/onboarding/register")}
                  >
                    Request Demo
                    <ArrowRight className="ml-2 w-5 h-5" />
                  </Button>

                  <p className="text-xs text-center text-gray-500 dark:text-zinc-500">
                    By submitting this form, you agree to our Privacy Policy
                  </p>
                </form>
              </CardContent>
            </Card>
          </div>
        </div>
      </section>

      {/* CTA Section */}
      <section className="py-20 px-4 sm:px-6 lg:px-8 bg-gradient-to-br from-[var(--brand-primary)] to-[var(--brand-primary-hover)]">
        <div className="max-w-4xl mx-auto text-center">
            <h2 className="text-3xl sm:text-4xl font-bold text-white mb-4">
            Join 500+ Healthcare Facilities Using {appName}
            </h2>
          <p className="text-lg text-white/90 mb-8">
            Start delivering better patient care with AI-powered hospital
            management today
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
            <Button
              onClick={() =>
                document
                  .getElementById("contact")
                  ?.scrollIntoView({ behavior: "smooth" })
              }
              size="lg"
              className="bg-white text-[var(--brand-primary)] hover:bg-gray-100 px-8 py-6 text-lg font-semibold"
            >
              Schedule a Demo
              <ArrowRight className="ml-2 w-5 h-5" />
            </Button>
            <Button
              onClick={() => router.push("/login")}
              size="lg"
              variant="outline"
              className="border-white text-white hover:bg-white/10 px-8 py-6 text-lg font-semibold"
            >
              Sign In
            </Button>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="py-12 px-4 sm:px-6 lg:px-8 border-t border-gray-200 dark:border-zinc-800 bg-white dark:bg-black">
        <div className="max-w-7xl mx-auto">
          <div className="flex flex-col md:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <img
                src={logoUrl}
                alt={appName}
                className="w-6 h-6 object-contain"
              />
              <span className="font-semibold text-gray-900 dark:text-white">
                {appName}
              </span>
            </div>
            <p className="text-sm text-gray-600 dark:text-zinc-400">
              © {new Date().getFullYear()} {appName}. All rights reserved.
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
