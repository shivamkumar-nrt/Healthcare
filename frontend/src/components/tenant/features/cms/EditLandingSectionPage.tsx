"use client";

/* eslint-disable @typescript-eslint/no-explicit-any, react/no-unescaped-entities */
// @ts-nocheck
import { useEffect, useState } from "react";
import Image from "next/image";
import { isSameOriginUpload } from "@/lib/uploaded-image";
import { useParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { ArrowLeft,
  Save,
  Plus,
  Trash2,
  GripVertical,
  Star,
  Heart,
  Sparkles,
  Bone,
  Baby,
  Stethoscope,
  Brain,
  Shield,
  Calendar,
  Users,
  Clock,
  Layout,
  Megaphone,
  MessageSquareQuote,
  ImagePlus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { toast } from "sonner";
import {
  DEFAULT_CMS_LANDING,
  cmsLandingService,
} from "@/services/cms-landing.service";
import { MediaManager } from "@/components/tenant/features/cms/components/MediaManager";
import type { MediaFile } from "@/services/file-manager.service";

const iconOptions = [
  { value: "Heart", label: "Heart", icon: Heart },
  { value: "Sparkles", label: "Sparkles", icon: Sparkles },
  { value: "Bone", label: "Bone", icon: Bone },
  { value: "Baby", label: "Baby", icon: Baby },
  { value: "Stethoscope", label: "Stethoscope", icon: Stethoscope },
  { value: "Brain", label: "Brain", icon: Brain },
  { value: "Shield", label: "Shield", icon: Shield },
  { value: "Calendar", label: "Calendar", icon: Calendar },
  { value: "Users", label: "Users", icon: Users },
  { value: "Clock", label: "Clock", icon: Clock },
];

const colorOptions = [
  { value: "red", label: "Red" },
  { value: "pink", label: "Pink" },
  { value: "orange", label: "Orange" },
  { value: "blue", label: "Blue" },
  { value: "purple", label: "Purple" },
  { value: "teal", label: "Teal" },
  { value: "green", label: "Green" },
  { value: "amber", label: "Amber" },
];

const requiredText = (label: string) => z.string().trim().min(1, `${label} is required`);

const heroSchema = z.object({
  badge: requiredText("Badge text"),
  title: requiredText("Title line 1"),
  titleHighlight: requiredText("Highlighted text"),
  subtitle: requiredText("Subtitle"),
  ctaPrimary: requiredText("Primary button"),
  ctaSecondary: requiredText("Secondary button"),
  heroImage: z.string().optional(),
  heroImageAlt: z.string().optional(),
  stats: z
    .array(
      z.object({
        id: z.string(),
        value: requiredText("Stat value"),
        label: requiredText("Stat label"),
      }).passthrough(),
    )
    .min(1, "Add at least one stat"),
}).passthrough();

const servicesSchema = z.object({
  badge: requiredText("Section badge"),
  title: requiredText("Section title"),
  description: requiredText("Section description"),
  items: z
    .array(
      z.object({
        id: z.string(),
        name: requiredText("Service name"),
        description: requiredText("Service description"),
      }).passthrough(),
    )
    .min(1, "Add at least one service"),
});

const doctorsSchema = z.object({
  badge: requiredText("Section badge"),
  title: requiredText("Section title"),
}).passthrough();

const aboutSchema = z.object({
  sectionBadge: requiredText("Section badge"),
  title: requiredText("Title"),
  description: requiredText("Description"),
  image: z.string().optional(),
  imageAlt: z.string().optional(),
  features: z
    .array(
      z.object({
        id: z.string(),
        title: requiredText("Feature title"),
        description: requiredText("Feature description"),
      }).passthrough(),
    )
    .min(1, "Add at least one feature"),
}).passthrough();

const testimonialsSchema = z.object({
  badge: requiredText("Section badge"),
  title: requiredText("Section title"),
  items: z
    .array(
      z.object({
        id: z.string(),
        name: requiredText("Patient name"),
        text: requiredText("Review text"),
      }).passthrough(),
    )
    .min(1, "Add at least one testimonial"),
});

const ctaSchema = z.object({
  title: requiredText("Title"),
  subtitle: requiredText("Subtitle"),
  ctaPrimary: requiredText("Primary button"),
  ctaSecondary: requiredText("Secondary button"),
  phone: requiredText("Phone number"),
}).passthrough();

const sectionMeta: Record<string, { label: string; icon: any }> = { hero: { label: "Hero Section", icon: Layout },
  services: { label: "Services / Departments", icon: Heart },
  doctors: { label: "Doctors", icon: Stethoscope },
  about: { label: "About / Why Choose Us", icon: Shield },
  testimonials: { label: "Testimonials", icon: MessageSquareQuote },
  cta: { label: "Call to Action", icon: Megaphone },
};

const defaultLandingSections = Object.fromEntries(
  DEFAULT_CMS_LANDING.sections.map((section) => [
    section.sectionKey,
    section.content,
  ]),
) as Record<string, any>;

export function EditLandingSectionPage() { const { sectionId } = useParams<{ sectionId: string }>();
  const { isHeaderPinned, setIsHeaderPinned , navigateTo } = useTenantDashboardContext();
  const { clearErrors, setError } = useForm();

  const meta = sectionMeta[sectionId || ""] || { label: "Section", icon: Layout };

  // ─── Hero State ───
  const [hero, setHero] = useState({ ...defaultLandingSections.hero });
  const [heroStats, setHeroStats] = useState([...defaultLandingSections.hero.stats]);

  // ─── Services State ───
  const [servicesHeader, setServicesHeader] = useState({
    badge: defaultLandingSections.services.badge,
    title: defaultLandingSections.services.title,
    description: defaultLandingSections.services.description,
  });
  const [services, setServices] = useState([...defaultLandingSections.services.items]);

  // ─── About State ───
  const [about, setAbout] = useState({ ...defaultLandingSections.about });
  const [aboutFeatures, setAboutFeatures] = useState([...defaultLandingSections.about.features]);

  // ─── Testimonials State ───
  const [testimonialsHeader, setTestimonialsHeader] = useState({
    badge: defaultLandingSections.testimonials.badge,
    title: defaultLandingSections.testimonials.title,
  });
  const [testimonials, setTestimonials] = useState([...defaultLandingSections.testimonials.items]);

  // ─── CTA State ───
  const [cta, setCta] = useState({ ...defaultLandingSections.cta });
  const [doctorsSection, setDoctorsSection] = useState({
    ...defaultLandingSections.doctors,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [isMediaManagerOpen, setIsMediaManagerOpen] = useState(false);
  const [currentImageField, setCurrentImageField] = useState<
    "heroImage" | "aboutImage" | null
  >(null);

  useEffect(() => {
    let mounted = true;
    cmsLandingService
      .getLanding()
      .then((landing) => {
        if (!mounted) return;
        const sectionByKey = Object.fromEntries(
          landing.sections.map((section) => [section.sectionKey, section]),
        );
        const heroContent = sectionByKey.hero?.content;
        if (heroContent) {
          setHero({ ...(heroContent as any) });
          setHeroStats([...(((heroContent as any).stats ?? []) as any[])]);
        }
        const servicesContent = sectionByKey.services?.content;
        if (servicesContent) {
          setServicesHeader({
            badge: (servicesContent as any).badge ?? "Our Departments",
            title: (servicesContent as any).title ?? "Specialized Medical Care",
            description:
              (servicesContent as any).description ??
              "We offer comprehensive healthcare services across multiple specialties with experienced professionals.",
          });
          setServices([...(((servicesContent as any).items ?? []) as any[])] as any);
        }
        const aboutContent = sectionByKey.about?.content;
        if (aboutContent) {
          setAbout({ ...(aboutContent as any) });
          setAboutFeatures([...(((aboutContent as any).features ?? []) as any[])]);
        }
        const testimonialsContent = sectionByKey.testimonials?.content;
        if (testimonialsContent) {
          setTestimonialsHeader({
            badge: (testimonialsContent as any).badge ?? "Testimonials",
            title: (testimonialsContent as any).title ?? "What Our Patients Say",
          });
          setTestimonials([...(((testimonialsContent as any).items ?? []) as any[])] as any);
        }
        const ctaContent = sectionByKey.cta?.content;
        if (ctaContent) setCta({ ...(ctaContent as any) });
        const doctorsContent = sectionByKey.doctors?.content;
        if (doctorsContent) setDoctorsSection({ ...(doctorsContent as any) });
      })
      .catch(() => {
        if (!mounted) return;
        const sectionByKey = Object.fromEntries(
          DEFAULT_CMS_LANDING.sections.map((section) => [
            section.sectionKey,
            section,
          ]),
        );
        setLoadError("Could not load saved CMS content. Showing defaults.");
        setDoctorsSection({ ...(sectionByKey.doctors.content as any) });
      })
      .finally(() => {
        if (mounted) setIsLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const validateCurrentSection = () => {
    const errors: Record<string, string> = {};
    const addZodErrors = (
      result: any,
      keyForPath: (path: (string | number)[]) => string,
    ) => {
      if (result.success) return;
      result.error.issues.forEach((issue: any) => {
        const key = keyForPath(issue.path);
        errors[key] = issue.message;
      });
    };

    if (sectionId === "hero") {
      addZodErrors(heroSchema.safeParse({ ...hero, stats: heroStats }), (path) => {
        if (path[0] === "stats" && typeof path[1] === "number") {
          const stat = heroStats[path[1]];
          return `heroStats.${stat?.id ?? path[1]}.${path[2] ?? ""}`;
        }
        if (path[0] === "stats") return "hero.stats";
        return `hero.${path.join(".")}`;
      });
    }

    if (sectionId === "services") {
      addZodErrors(servicesSchema.safeParse({ ...servicesHeader, items: services }), (path) => {
        if (path[0] === "items" && typeof path[1] === "number") {
          const svc = services[path[1]];
          return `services.${svc?.id ?? path[1]}.${path[2] ?? ""}`;
        }
        return `servicesHeader.${path.join(".")}`;
      });
    }

    if (sectionId === "doctors") {
      addZodErrors(doctorsSchema.safeParse(doctorsSection), (path) => `doctors.${path.join(".")}`);
    }

    if (sectionId === "about") {
      addZodErrors(aboutSchema.safeParse({ ...about, features: aboutFeatures }), (path) => {
        if (path[0] === "features" && typeof path[1] === "number") {
          const feature = aboutFeatures[path[1]];
          return `aboutFeatures.${feature?.id ?? path[1]}.${path[2] ?? ""}`;
        }
        if (path[0] === "features") return "aboutFeatures";
        return `about.${path.join(".")}`;
      });
    }

    if (sectionId === "testimonials") {
      addZodErrors(testimonialsSchema.safeParse({ ...testimonialsHeader, items: testimonials }), (path) => {
        if (path[0] === "items" && typeof path[1] === "number") {
          const testimonial = testimonials[path[1]];
          return `testimonials.${testimonial?.id ?? path[1]}.${path[2] ?? ""}`;
        }
        return `testimonialsHeader.${path.join(".")}`;
      });
    }

    if (sectionId === "cta") {
      addZodErrors(ctaSchema.safeParse(cta), (path) => `cta.${path.join(".")}`);
    }

    return errors;
  };

  const handleSave = () => {
    if (!sectionId || !sectionMeta[sectionId]) {
      toast.error("Invalid CMS section");
      return;
    }
    const errors = validateCurrentSection();
    clearErrors();
    Object.entries(errors).forEach(([name, message]) => {
      setError(name as any, { type: "manual", message });
    });
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      const message = "Please fix the highlighted CMS fields";
      setFormError(message);
      toast.error(message);
      return;
    }

    const contentBySection = {
      hero: { ...hero, stats: heroStats },
      services: { ...servicesHeader, items: services },
      doctors: doctorsSection,
      about: { ...about, features: aboutFeatures },
      testimonials: { ...testimonialsHeader, items: testimonials },
      cta,
    };
    setIsSaving(true);
    setFormError(null);
    const toastId = toast.loading("Saving CMS section...");
    cmsLandingService
      .updateSection(sectionId as any, (contentBySection as any)[sectionId])
      .then(() => {
        toast.success("CMS section saved", { id: toastId });
        navigateTo("/cms/landing-page");
      })
      .catch((error) => {
        const message =
          error instanceof Error ? error.message : "Failed to save CMS section";
        setFormError(message);
        toast.error(message, { id: toastId });
      })
      .finally(() => setIsSaving(false));
  };

  const handleCancel = () => { navigateTo("/cms/landing-page");
  };

  const renderError = (name: string) =>
    fieldErrors[name] ? (
      <p className="mt-1 text-[0.6875rem] text-red-500">{fieldErrors[name]}</p>
    ) : null;

  // ─── Service helpers ───
  const openImagePicker = (field: "heroImage" | "aboutImage") => {
    setCurrentImageField(field);
    setIsMediaManagerOpen(true);
  };

  const handleImageSelected = (file: MediaFile) => {
    const altText = file.alt || file.title || file.name;
    if (currentImageField === "heroImage") {
      setHero((prev: any) => ({
        ...prev,
        heroImage: file.url,
        heroImageAlt: altText,
      }));
    }
    if (currentImageField === "aboutImage") {
      setAbout((prev: any) => ({
        ...prev,
        image: file.url,
        imageAlt: altText,
      }));
    }
    setIsMediaManagerOpen(false);
  };

  const selectedImageUrl =
    currentImageField === "heroImage"
      ? (hero as any).heroImage
      : currentImageField === "aboutImage"
        ? (about as any).image
        : undefined;

  const renderImageSelector = (
    value: string | undefined,
    label: string,
    field: "heroImage" | "aboutImage",
    altValue: string | undefined,
    onAltChange: (value: string) => void,
    onRemove: () => void,
  ) => (
    <div className="space-y-3">
      <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
        {label}
      </Label>
      {value ? (
        <div className="relative rounded-lg overflow-hidden border border-gray-200 dark:border-zinc-800 group">
          <Image
            src={value}
            alt={label}
            width={960}
            height={440}
            unoptimized={isSameOriginUpload(value)}
            className="w-full h-44 object-cover"
          />
          <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
            <Button
              size="sm"
              variant="outline"
              className="bg-white/90 hover:bg-white text-black"
              onClick={() => openImagePicker(field)}
            >
              <ImagePlus className="h-4 w-4 mr-2" />
              Change
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="bg-white/90 hover:bg-white text-black"
              onClick={onRemove}
            >
              Remove
            </Button>
          </div>
        </div>
      ) : (
        <Button
          variant="outline"
          className="w-full h-32 border-dashed border-2"
          onClick={() => openImagePicker(field)}
        >
          <div className="flex flex-col items-center gap-2">
            <ImagePlus className="h-8 w-8 text-gray-400" />
            <span className="text-sm text-gray-600 dark:text-zinc-400">
              Select Image
            </span>
          </div>
        </Button>
      )}
      <div>
        <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
          Alt Text
        </Label>
        <Input
          value={altValue || ""}
          onChange={(e) => onAltChange(e.target.value)}
          placeholder="Describe this image"
        />
      </div>
    </div>
  );

  const addService = () => { setServices((prev) => [
      ...prev,
      { id: `svc-${Date.now()}`,
        name: "",
        icon: "Heart",
        color: "blue",
        description: "",
      },
    ]);
  };
  const removeService = (id: string) => { setServices((prev) => prev.filter((s) => s.id !== id));
  };
  const updateService = (id: string, field: string, value: string) => { setServices((prev) =>
      prev.map((s) => (s.id === id ? { ...s, [field]: value } : s))
    );
  };

  // ─── Stat helpers ───
  const addStat = () => { setHeroStats((prev) => [
      ...prev,
      { id: `stat-${Date.now()}`, value: "", label: "" },
    ]);
  };
  const removeStat = (id: string) => { setHeroStats((prev) => prev.filter((s) => s.id !== id));
  };
  const updateStat = (id: string, field: string, value: string) => { setHeroStats((prev) =>
      prev.map((s) => (s.id === id ? { ...s, [field]: value } : s))
    );
  };

  // ─── About feature helpers ───
  const addFeature = () => { setAboutFeatures((prev) => [
      ...prev,
      { id: `feat-${Date.now()}`, icon: "Shield", title: "", description: "" },
    ]);
  };
  const removeFeature = (id: string) => { setAboutFeatures((prev) => prev.filter((f) => f.id !== id));
  };
  const updateFeature = (id: string, field: string, value: string) => { setAboutFeatures((prev) =>
      prev.map((f) => (f.id === id ? { ...f, [field]: value } : f))
    );
  };

  // ─── Testimonial helpers ───
  const addTestimonial = () => { setTestimonials((prev) => [
      ...prev,
      { id: `test-${Date.now()}`, name: "", text: "", rating: 5 },
    ]);
  };
  const removeTestimonial = (id: string) => { setTestimonials((prev) => prev.filter((t) => t.id !== id));
  };
  const updateTestimonial = (id: string, field: string, value: any) => { setTestimonials((prev) =>
      prev.map((t) => (t.id === id ? { ...t, [field]: value } : t))
    );
  };

  return (
    <>
      <PageHeader
        title={`Edit ${meta.label}`}
        breadcrumbs={[
          { label: "CMS", onClick: () => console.log("CMS") },
          { label: "Landing Page",
            onClick: () => navigateTo("/cms/landing-page"),
          },
          { label: `Edit ${meta.label}` },
        ]}
        actions={[
          { label: "Cancel",
            icon: ArrowLeft,
            onClick: handleCancel,
            variant: "outline",
          },
          { label: isSaving ? "Saving..." : "Save Changes",
            icon: Save,
            onClick: handleSave,
            variant: "primary",
            disabled: isSaving || isLoading,
          },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        {isLoading && (
          <div className="mb-3 rounded-lg border border-gray-200 dark:border-zinc-800 px-4 py-3 text-sm text-gray-600 dark:text-zinc-400">
            Loading CMS section content...
          </div>
        )}
        {loadError && (
          <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
            {loadError}
          </div>
        )}
        {formError && (
          <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
            {formError}
          </div>
        )}
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black">
          {/* ═══════════════ HERO SECTION ═══════════════ */}
          {sectionId === "hero" && (
            <>
              {/* Hero Text */}
              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
                <div>
                  <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                    Hero Content
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Main headline and subtitle that visitors see first.
                  </p>
                </div>
                <div className="space-y-4">
                  <div>
                    <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                      Badge Text <span className="text-red-500">*</span>
                    </Label>
                    <Input
                      value={hero.badge}
                      onChange={(e) => setHero({ ...hero, badge: e.target.value })}
                    />
                    {renderError("hero.badge")}
                  </div>
                  <div className="grid md:grid-cols-2 gap-4">
                    <div>
                      <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                        Title Line 1 <span className="text-red-500">*</span>
                      </Label>
                      <Input
                        value={hero.title}
                        onChange={(e) => setHero({ ...hero, title: e.target.value })}
                      />
                      {renderError("hero.title")}
                    </div>
                    <div>
                      <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                        Highlighted Text <span className="text-red-500">*</span>
                      </Label>
                      <Input
                        value={hero.titleHighlight}
                        onChange={(e) =>
                          setHero({ ...hero, titleHighlight: e.target.value })
                        }
                      />
                      {renderError("hero.titleHighlight")}
                    </div>
                  </div>
                  <div>
                    <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                      Subtitle <span className="text-red-500">*</span>
                    </Label>
                    <Textarea
                      value={hero.subtitle}
                      onChange={(e) =>
                        setHero({ ...hero, subtitle: e.target.value })
                      }
                      rows={3}
                    />
                    {renderError("hero.subtitle")}
                  </div>
                </div>
              </div>

              {/* Hero Image */}
              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
                <div>
                  <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                    Hero Image
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Main visual shown beside the hero text.
                  </p>
                </div>
                {renderImageSelector(
                  (hero as any).heroImage,
                  "Hero Image",
                  "heroImage",
                  (hero as any).heroImageAlt,
                  (value) =>
                    setHero((prev: any) => ({ ...prev, heroImageAlt: value })),
                  () =>
                    setHero((prev: any) => ({
                      ...prev,
                      heroImage: "",
                      heroImageAlt: "",
                    })),
                )}
              </div>

              {/* CTA Buttons */}
              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
                <div>
                  <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                    CTA Buttons
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Customize the call-to-action button labels.
                  </p>
                </div>
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                      Primary Button <span className="text-red-500">*</span>
                    </Label>
                    <Input
                      value={hero.ctaPrimary}
                      onChange={(e) =>
                        setHero({ ...hero, ctaPrimary: e.target.value })
                      }
                    />
                    {renderError("hero.ctaPrimary")}
                  </div>
                  <div>
                    <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                      Secondary Button <span className="text-red-500">*</span>
                    </Label>
                    <Input
                      value={hero.ctaSecondary}
                      onChange={(e) =>
                        setHero({ ...hero, ctaSecondary: e.target.value })
                      }
                    />
                    {renderError("hero.ctaSecondary")}
                  </div>
                </div>
              </div>

              {/* Quick Stats */}
              <div className="px-4 md:px-6 py-4 md:py-6 items-start">
                <div className="mb-4">
                  <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                    Quick Stats
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Counters displayed below the hero text.
                  </p>
                </div>
                <div className="space-y-3">
                  {heroStats.map((stat) => (
                    <div
                      key={stat.id}
                      className="flex items-center gap-3 p-3 rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900/50"
                    >
                      <GripVertical className="w-4 h-4 text-gray-300 dark:text-zinc-700 cursor-grab flex-shrink-0" />
                      <div className="flex-1 grid grid-cols-2 gap-3">
                        <div>
                          <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1 block">
                            Value <span className="text-red-500">*</span>
                          </Label>
                          <Input
                            value={stat.value}
                            onChange={(e) =>
                              updateStat(stat.id, "value", e.target.value)
                            }
                            placeholder="e.g. 15+"
                          />
                          {renderError(`heroStats.${stat.id}.value`)}
                        </div>
                        <div>
                          <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1 block">
                            Label <span className="text-red-500">*</span>
                          </Label>
                          <Input
                            value={stat.label}
                            onChange={(e) =>
                              updateStat(stat.id, "label", e.target.value)
                            }
                            placeholder="e.g. Expert Doctors"
                          />
                          {renderError(`heroStats.${stat.id}.label`)}
                        </div>
                      </div>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-red-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 flex-shrink-0"
                        onClick={() => removeStat(stat.id)}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  ))}
                  <Button
                    variant="outline"
                    size="sm"
                    className="border-dashed border-gray-300 dark:border-zinc-700"
                    onClick={addStat}
                  >
                    <Plus className="w-3.5 h-3.5 mr-1.5" />
                    Add Stat
                  </Button>
                </div>
              </div>
            </>
          )}

          {/* ═══════════════ SERVICES SECTION ═══════════════ */}
          {sectionId === "services" && (
            <>
              {/* Section Header Text */}
              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
                <div>
                  <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                    Section Header
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Title and description shown above the services grid.
                  </p>
                </div>
                <div className="space-y-4">
                  <div>
                    <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                      Section Badge <span className="text-red-500">*</span>
                    </Label>
                    <Input
                      value={servicesHeader.badge}
                      onChange={(e) =>
                        setServicesHeader({ ...servicesHeader, badge: e.target.value })
                      }
                    />
                    {renderError("servicesHeader.badge")}
                  </div>
                  <div>
                    <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                      Section Title <span className="text-red-500">*</span>
                    </Label>
                    <Input
                      value={servicesHeader.title}
                      onChange={(e) =>
                        setServicesHeader({ ...servicesHeader, title: e.target.value })
                      }
                    />
                    {renderError("servicesHeader.title")}
                  </div>
                  <div>
                    <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                      Section Description <span className="text-red-500">*</span>
                    </Label>
                    <Textarea
                      value={servicesHeader.description}
                      onChange={(e) =>
                        setServicesHeader({
                          ...servicesHeader,
                          description: e.target.value,
                        })
                      }
                      rows={2}
                    />
                    {renderError("servicesHeader.description")}
                  </div>
                </div>
              </div>

              {/* Services List */}
              <div className="px-4 md:px-6 py-4 md:py-6 items-start">
                <div className="mb-4">
                  <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                    Services List
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Add, edit or remove departments/services shown on the landing page.
                  </p>
                </div>
                <div className="space-y-3">
                  {services.map((svc, idx) => (
                    <div
                      key={svc.id}
                      className="p-4 rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900/50"
                    >
                      <div className="flex items-center justify-between mb-3">
                        <div className="flex items-center gap-2">
                          <GripVertical className="w-4 h-4 text-gray-300 dark:text-zinc-700 cursor-grab" />
                          <span className="text-xs text-gray-500 dark:text-zinc-500" style={{ fontWeight: 600 }}>
                            Service {idx + 1}
                          </span>
                        </div>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-red-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20"
                          onClick={() => removeService(svc.id)}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                      <div className="grid md:grid-cols-2 gap-3 mb-3">
                        <div>
                          <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1 block">
                            Name <span className="text-red-500">*</span>
                          </Label>
                          <Input
                            value={svc.name}
                            onChange={(e) =>
                              updateService(svc.id, "name", e.target.value)
                            }
                            placeholder="e.g. Cardiology"
                          />
                          {renderError(`services.${svc.id}.name`)}
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1 block">
                              Icon
                            </Label>
                            <Select
                              value={svc.icon}
                              onValueChange={(val) =>
                                updateService(svc.id, "icon", val)
                              }
                            >
                              <SelectTrigger>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {iconOptions.map((opt) => (
                                  <SelectItem key={opt.value} value={opt.value}>
                                    <span className="flex items-center gap-1.5">
                                      <opt.icon className="w-3.5 h-3.5" />
                                      {opt.label}
                                    </span>
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                          <div>
                            <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1 block">
                              Color
                            </Label>
                            <Select
                              value={svc.color}
                              onValueChange={(val) =>
                                updateService(svc.id, "color", val)
                              }
                            >
                              <SelectTrigger>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {colorOptions.map((opt) => (
                                  <SelectItem key={opt.value} value={opt.value}>
                                    <span className="flex items-center gap-1.5">
                                      <span
                                        className="w-3 h-3 rounded-full"
                                        style={{ backgroundColor:
                                            opt.value === "red"
                                              ? "#ef4444"
                                              : opt.value === "pink"
                                              ? "#ec4899"
                                              : opt.value === "orange"
                                              ? "#f97316"
                                              : opt.value === "blue"
                                              ? "#3b82f6"
                                              : opt.value === "purple"
                                              ? "#a855f7"
                                              : opt.value === "teal"
                                              ? "#14b8a6"
                                              : opt.value === "green"
                                              ? "#22c55e"
                                              : "#f59e0b",
                                        }}
                                      />
                                      {opt.label}
                                    </span>
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                        </div>
                      </div>
                      <div>
                        <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1 block">
                          Description <span className="text-red-500">*</span>
                        </Label>
                        <Textarea
                          value={svc.description}
                          onChange={(e) =>
                            updateService(svc.id, "description", e.target.value)
                          }
                          rows={2}
                          placeholder="Brief description of this service..."
                        />
                        {renderError(`services.${svc.id}.description`)}
                      </div>
                    </div>
                  ))}
                  <Button
                    variant="outline"
                    size="sm"
                    className="border-dashed border-gray-300 dark:border-zinc-700"
                    onClick={addService}
                  >
                    <Plus className="w-3.5 h-3.5 mr-1.5" />
                    Add Service
                  </Button>
                </div>
              </div>
            </>
          )}

          {/* ═══════════════ ABOUT SECTION ═══════════════ */}
          {sectionId === "about" && (
            <>
              {/* About Text */}
              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
                <div>
                  <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                    Section Content
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Main heading and description for the "Why Choose Us" section.
                  </p>
                </div>
                <div className="space-y-4">
                  <div>
                    <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                      Section Badge
                    </Label>
                    <Input
                      value={about.sectionBadge}
                      onChange={(e) =>
                        setAbout({ ...about, sectionBadge: e.target.value })
                      }
                    />
                    {renderError("about.sectionBadge")}
                  </div>
                  <div>
                    <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                      Title <span className="text-red-500">*</span>
                    </Label>
                    <Input
                      value={about.title}
                      onChange={(e) =>
                        setAbout({ ...about, title: e.target.value })
                      }
                    />
                    {renderError("about.title")}
                  </div>
                  <div>
                    <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                      Description <span className="text-red-500">*</span>
                    </Label>
                    <Textarea
                      value={about.description}
                      onChange={(e) =>
                        setAbout({ ...about, description: e.target.value })
                      }
                      rows={3}
                    />
                    {renderError("about.description")}
                  </div>
                </div>
              </div>

              {/* About Image */}
              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
                <div>
                  <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                    Section Image
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Image displayed beside the about section content.
                  </p>
                </div>
                {renderImageSelector(
                  (about as any).image,
                  "About Image",
                  "aboutImage",
                  (about as any).imageAlt,
                  (value) =>
                    setAbout((prev: any) => ({ ...prev, imageAlt: value })),
                  () =>
                    setAbout((prev: any) => ({
                      ...prev,
                      image: "",
                      imageAlt: "",
                    })),
                )}
              </div>

              {/* Features List */}
              <div className="px-4 md:px-6 py-4 md:py-6 items-start">
                <div className="mb-4">
                  <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                    Key Features
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Highlight points that differentiate your clinic.
                  </p>
                </div>
                <div className="space-y-3">
                  {aboutFeatures.map((feat, idx) => (
                    <div
                      key={feat.id}
                      className="p-4 rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900/50"
                    >
                      <div className="flex items-center justify-between mb-3">
                        <div className="flex items-center gap-2">
                          <GripVertical className="w-4 h-4 text-gray-300 dark:text-zinc-700 cursor-grab" />
                          <span className="text-xs text-gray-500 dark:text-zinc-500" style={{ fontWeight: 600 }}>
                            Feature {idx + 1}
                          </span>
                        </div>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-red-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20"
                          onClick={() => removeFeature(feat.id)}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                      <div className="grid md:grid-cols-[1fr_140px] gap-3 mb-3">
                        <div>
                          <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1 block">
                            Title <span className="text-red-500">*</span>
                          </Label>
                          <Input
                            value={feat.title}
                            onChange={(e) =>
                              updateFeature(feat.id, "title", e.target.value)
                            }
                          />
                          {renderError(`aboutFeatures.${feat.id}.title`)}
                        </div>
                        <div>
                          <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1 block">
                            Icon
                          </Label>
                          <Select
                            value={feat.icon}
                            onValueChange={(val) =>
                              updateFeature(feat.id, "icon", val)
                            }
                          >
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {iconOptions.map((opt) => (
                                <SelectItem key={opt.value} value={opt.value}>
                                  <span className="flex items-center gap-1.5">
                                    <opt.icon className="w-3.5 h-3.5" />
                                    {opt.label}
                                  </span>
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                      <div>
                        <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1 block">
                          Description <span className="text-red-500">*</span>
                        </Label>
                        <Textarea
                          value={feat.description}
                          onChange={(e) =>
                            updateFeature(feat.id, "description", e.target.value)
                          }
                          rows={2}
                        />
                        {renderError(`aboutFeatures.${feat.id}.description`)}
                      </div>
                    </div>
                  ))}
                  <Button
                    variant="outline"
                    size="sm"
                    className="border-dashed border-gray-300 dark:border-zinc-700"
                    onClick={addFeature}
                  >
                    <Plus className="w-3.5 h-3.5 mr-1.5" />
                    Add Feature
                  </Button>
                </div>
              </div>
            </>
          )}

          {/* ═══════════════ TESTIMONIALS SECTION ═══════════════ */}
          {sectionId === "testimonials" && (
            <div className="px-4 md:px-6 py-4 md:py-6 items-start">
              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 pb-4 mb-4 items-start border-b border-gray-200 dark:border-zinc-800">
                <div>
                  <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                    Section Header
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Heading text shown above patient reviews.
                  </p>
                </div>
                <div className="space-y-4">
                  <div>
                    <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                      Section Badge <span className="text-red-500">*</span>
                    </Label>
                    <Input
                      value={testimonialsHeader.badge}
                      onChange={(e) =>
                        setTestimonialsHeader({
                          ...testimonialsHeader,
                          badge: e.target.value,
                        })
                      }
                    />
                    {renderError("testimonialsHeader.badge")}
                  </div>
                  <div>
                    <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                      Section Title <span className="text-red-500">*</span>
                    </Label>
                    <Input
                      value={testimonialsHeader.title}
                      onChange={(e) =>
                        setTestimonialsHeader({
                          ...testimonialsHeader,
                          title: e.target.value,
                        })
                      }
                    />
                    {renderError("testimonialsHeader.title")}
                  </div>
                </div>
              </div>
              <div className="mb-4">
                <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                  Patient Testimonials
                </h3>
                <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                  Manage patient reviews displayed on the landing page.
                </p>
              </div>
              <div className="space-y-3">
                {testimonials.map((t, idx) => (
                  <div
                    key={t.id}
                    className="p-4 rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900/50"
                  >
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex items-center gap-2">
                        <GripVertical className="w-4 h-4 text-gray-300 dark:text-zinc-700 cursor-grab" />
                        <span className="text-xs text-gray-500 dark:text-zinc-500" style={{ fontWeight: 600 }}>
                          Testimonial {idx + 1}
                        </span>
                      </div>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-red-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20"
                        onClick={() => removeTestimonial(t.id)}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                    <div className="grid md:grid-cols-[1fr_120px] gap-3 mb-3">
                      <div>
                        <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1 block">
                          Patient Name <span className="text-red-500">*</span>
                        </Label>
                        <Input
                          value={t.name}
                          onChange={(e) =>
                            updateTestimonial(t.id, "name", e.target.value)
                          }
                        />
                        {renderError(`testimonials.${t.id}.name`)}
                      </div>
                      <div>
                        <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1 block">
                          Rating <span className="text-red-500">*</span>
                        </Label>
                        <Select
                          value={String(t.rating)}
                          onValueChange={(val) =>
                            updateTestimonial(t.id, "rating", Number(val))
                          }
                        >
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {[5, 4, 3, 2, 1].map((r) => (
                              <SelectItem key={r} value={String(r)}>
                                <span className="flex items-center gap-1">
                                  {Array.from({ length: r }).map((_, i) => (
                                    <Star
                                      key={i}
                                      className="w-3 h-3 text-amber-400 fill-amber-400"
                                    />
                                  ))}
                                  <span className="ml-1 text-xs">{r}/5</span>
                                </span>
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                    <div>
                      <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1 block">
                        Review Text <span className="text-red-500">*</span>
                      </Label>
                      <Textarea
                        value={t.text}
                        onChange={(e) =>
                          updateTestimonial(t.id, "text", e.target.value)
                        }
                        rows={2}
                        placeholder="What did the patient say?"
                      />
                      {renderError(`testimonials.${t.id}.text`)}
                    </div>
                  </div>
                ))}
                <Button
                  variant="outline"
                  size="sm"
                  className="border-dashed border-gray-300 dark:border-zinc-700"
                  onClick={addTestimonial}
                >
                  <Plus className="w-3.5 h-3.5 mr-1.5" />
                  Add Testimonial
                </Button>
              </div>
            </div>
          )}

          {/* ═══════════════ CTA SECTION ═══════════════ */}
          {sectionId === "doctors" && (
            <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
              <div>
                <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                  Doctors Section
                </h3>
                <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                  Manage heading text for the featured doctors area. Doctor profiles stay synced from staff and schedule data.
                </p>
              </div>
              <div className="space-y-4">
                <div>
                  <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                    Section Badge <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    value={doctorsSection.badge}
                    onChange={(e) =>
                      setDoctorsSection({ ...doctorsSection, badge: e.target.value })
                    }
                  />
                  {renderError("doctors.badge")}
                </div>
                <div>
                  <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                    Section Title <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    value={doctorsSection.title}
                    onChange={(e) =>
                      setDoctorsSection({ ...doctorsSection, title: e.target.value })
                    }
                  />
                  {renderError("doctors.title")}
                </div>
              </div>
            </div>
          )}

          {sectionId === "cta" && (
            <>
              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
                <div>
                  <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                    CTA Content
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Bottom call-to-action banner text.
                  </p>
                </div>
                <div className="space-y-4">
                  <div>
                    <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                      Title <span className="text-red-500">*</span>
                    </Label>
                    <Input
                      value={cta.title}
                      onChange={(e) => setCta({ ...cta, title: e.target.value })}
                    />
                    {renderError("cta.title")}
                  </div>
                  <div>
                    <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                      Subtitle <span className="text-red-500">*</span>
                    </Label>
                    <Textarea
                      value={cta.subtitle}
                      onChange={(e) =>
                        setCta({ ...cta, subtitle: e.target.value })
                      }
                      rows={2}
                    />
                    {renderError("cta.subtitle")}
                  </div>
                </div>
              </div>

              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
                <div>
                  <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                    CTA Buttons & Contact
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Button labels and phone number for the CTA section.
                  </p>
                </div>
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                      Primary Button <span className="text-red-500">*</span>
                    </Label>
                    <Input
                      value={cta.ctaPrimary}
                      onChange={(e) =>
                        setCta({ ...cta, ctaPrimary: e.target.value })
                      }
                    />
                    {renderError("cta.ctaPrimary")}
                  </div>
                  <div>
                    <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                      Secondary Button <span className="text-red-500">*</span>
                    </Label>
                    <Input
                      value={cta.ctaSecondary}
                      onChange={(e) =>
                        setCta({ ...cta, ctaSecondary: e.target.value })
                      }
                    />
                    {renderError("cta.ctaSecondary")}
                  </div>
                  <div className="md:col-span-2">
                    <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                      Phone Number <span className="text-red-500">*</span>
                    </Label>
                    <Input
                      value={cta.phone}
                      onChange={(e) => setCta({ ...cta, phone: e.target.value })}
                      placeholder="+91 80 4567 8900"
                    />
                    {renderError("cta.phone")}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
      <MediaManager
        open={isMediaManagerOpen}
        onClose={() => setIsMediaManagerOpen(false)}
        onSelect={handleImageSelected}
        selectedFileUrl={selectedImageUrl}
      />
    </>
  );
}







