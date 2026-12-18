import { clientApi } from "@/lib/client-api";
import { revalidateCmsFrontendCache } from "./cms-cache.service";

export type CmsLandingSectionKey =
  | "hero"
  | "services"
  | "doctors"
  | "about"
  | "testimonials"
  | "cta";

export type CmsNavigationArea =
  | "header"
  | "footer_quick_links"
  | "footer_departments";

export type CmsNavigationLinkType = "internal" | "external";

export interface CmsLandingSection<TContent = Record<string, unknown>> {
  sectionKey: CmsLandingSectionKey;
  enabled: boolean;
  sortOrder: number;
  content: TContent;
  updatedAt?: string;
}

export interface CmsLandingResponse {
  sections: CmsLandingSection[];
}

export interface CmsNavigationItem {
  id: string;
  area: CmsNavigationArea;
  label: string;
  url: string;
  linkType: CmsNavigationLinkType;
  sortOrder: number;
  enabled: boolean;
  openInNewTab: boolean;
  updatedAt?: string;
}

export interface CmsNavigationResponse {
  items: CmsNavigationItem[];
}

export interface HeroContent {
  badge: string;
  title: string;
  titleHighlight: string;
  subtitle: string;
  ctaPrimary: string;
  ctaSecondary: string;
  heroImage?: string;
  heroImageAlt?: string;
  stats: Array<{ id: string; value: string; label: string }>;
}

export interface ServicesContent {
  badge: string;
  title: string;
  description: string;
  items: Array<{
    id: string;
    name: string;
    icon: string;
    color: string;
    description: string;
  }>;
}

export interface DoctorsContent {
  badge: string;
  title: string;
  featuredDoctorIds: string[];
}

export interface AboutContent {
  sectionBadge: string;
  title: string;
  description: string;
  image?: string;
  imageAlt?: string;
  features: Array<{
    id: string;
    icon: string;
    title: string;
    description: string;
  }>;
}

export interface TestimonialsContent {
  badge: string;
  title: string;
  items: Array<{ id: string; name: string; text: string; rating: number }>;
}

export interface CtaContent {
  title: string;
  subtitle: string;
  ctaPrimary: string;
  ctaSecondary: string;
  phone: string;
}

export const DEFAULT_CMS_LANDING: CmsLandingResponse = {
  sections: [
    {
      sectionKey: "hero",
      enabled: true,
      sortOrder: 1,
      content: {
        badge: "Trusted Multi-Specialty Hospital",
        title: "Your Health,",
        titleHighlight: "Our Priority",
        subtitle:
          "Experience world-class healthcare with compassionate doctors, cutting-edge technology, and personalized treatment plans.",
        ctaPrimary: "Book Appointment",
        ctaSecondary: "View Our Doctors",
        heroImage:
          "https://images.unsplash.com/photo-1769147555720-71fc71bfc216?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxtb2Rlcm4lMjBob3NwaXRhbCUyMGJ1aWxkaW5nJTIwZXh0ZXJpb3J8ZW58MXx8fHwxNzczMDE4NDU5fDA&ixlib=rb-4.1.0&q=80&w=1080&utm_source=figma&utm_medium=referral",
        heroImageAlt: "Hospital",
        stats: [
          { id: "stat-1", value: "15+", label: "Expert Doctors" },
          { id: "stat-2", value: "25K+", label: "Happy Patients" },
          { id: "stat-3", value: "6+", label: "Departments" },
          { id: "stat-4", value: "98%", label: "Success Rate" },
        ],
      } satisfies HeroContent,
    },
    {
      sectionKey: "services",
      enabled: true,
      sortOrder: 2,
      content: {
        badge: "Our Departments",
        title: "Specialized Medical Care",
        description:
          "We offer comprehensive healthcare services across multiple specialties with experienced professionals.",
        items: [
          { id: "svc-1", name: "Cardiology", icon: "Heart", color: "red", description: "Expert cardiac care with latest interventional procedures." },
          { id: "svc-2", name: "Dermatology", icon: "Sparkles", color: "pink", description: "Advanced skin care, cosmetic and clinical treatments." },
          { id: "svc-3", name: "Orthopedics", icon: "Bone", color: "orange", description: "Joint replacement, sports medicine and trauma care." },
          { id: "svc-4", name: "Pediatrics", icon: "Baby", color: "blue", description: "Comprehensive child healthcare from newborn to adolescent." },
          { id: "svc-5", name: "Gynecology", icon: "Stethoscope", color: "purple", description: "Women's health, obstetrics and reproductive care." },
          { id: "svc-6", name: "General Medicine", icon: "Brain", color: "teal", description: "Preventive health, diagnostics and chronic care management." },
        ],
      } satisfies ServicesContent,
    },
    {
      sectionKey: "doctors",
      enabled: true,
      sortOrder: 3,
      content: {
        badge: "Our Doctors",
        title: "Meet Our Experts",
        featuredDoctorIds: [],
      } satisfies DoctorsContent,
    },
    {
      sectionKey: "about",
      enabled: true,
      sortOrder: 4,
      content: {
        sectionBadge: "Why Choose Us",
        title: "Excellence in Every Aspect of Care",
        description:
          "We combine the expertise of leading specialists with state-of-the-art infrastructure to deliver exceptional patient outcomes.",
        image:
          "https://images.unsplash.com/photo-1758691461935-202e2ef6b69f?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxtZWRpY2FsJTIwZG9jdG9yJTIwY29uc3VsdGF0aW9uJTIwcGF0aWVudHxlbnwxfHx8fDE3NzMxMjI2NDl8MA&ixlib=rb-4.1.0&q=80&w=1080&utm_source=figma&utm_medium=referral",
        imageAlt: "Doctor consultation",
        features: [
          { id: "feat-1", icon: "Shield", title: "Board-Certified Specialists", description: "All our doctors are highly qualified with extensive experience." },
          { id: "feat-2", icon: "Calendar", title: "Easy Online Booking", description: "Book appointments anytime from anywhere with instant confirmation." },
          { id: "feat-3", icon: "Users", title: "Patient-Centric Approach", description: "Personalized treatment plans tailored to your unique needs." },
          { id: "feat-4", icon: "Clock", title: "Minimal Wait Times", description: "Efficient scheduling ensures you spend less time waiting." },
        ],
      } satisfies AboutContent,
    },
    {
      sectionKey: "testimonials",
      enabled: true,
      sortOrder: 5,
      content: {
        badge: "Testimonials",
        title: "What Our Patients Say",
        items: [
          { id: "test-1", name: "Anita Mehta", text: "Exceptional care from Dr. Rajesh Kumar. The entire team was supportive and professional.", rating: 5 },
          { id: "test-2", name: "Vikram Singh", text: "Booked an appointment online and the whole experience was seamless. Highly recommend!", rating: 5 },
          { id: "test-3", name: "Priya Nair", text: "State-of-the-art facility with caring staff. My child's pediatric checkup was thorough.", rating: 4 },
        ],
      } satisfies TestimonialsContent,
    },
    {
      sectionKey: "cta",
      enabled: true,
      sortOrder: 6,
      content: {
        title: "Ready to Book Your Appointment?",
        subtitle:
          "Take the first step towards better health. Book your consultation today.",
        ctaPrimary: "Book Now",
        ctaSecondary: "Call Us",
        phone: "+91 80 4567 8900",
      } satisfies CtaContent,
    },
  ],
};

export const DEFAULT_CMS_NAVIGATION: CmsNavigationResponse = {
  items: [
    { id: "header-home", area: "header", label: "Home", url: "/", linkType: "internal", sortOrder: 1, enabled: true, openInNewTab: false },
    { id: "header-doctors", area: "header", label: "Doctors", url: "/doctors", linkType: "internal", sortOrder: 2, enabled: true, openInNewTab: false },
    { id: "header-services", area: "header", label: "Services", url: "/services", linkType: "internal", sortOrder: 3, enabled: true, openInNewTab: false },
    { id: "header-about", area: "header", label: "About", url: "/about", linkType: "internal", sortOrder: 4, enabled: true, openInNewTab: false },
    { id: "header-contact", area: "header", label: "Contact", url: "/contact", linkType: "internal", sortOrder: 5, enabled: true, openInNewTab: false },
    { id: "footer-home", area: "footer_quick_links", label: "Home", url: "/", linkType: "internal", sortOrder: 1, enabled: true, openInNewTab: false },
    { id: "footer-doctors", area: "footer_quick_links", label: "Doctors", url: "/doctors", linkType: "internal", sortOrder: 2, enabled: true, openInNewTab: false },
    { id: "footer-services", area: "footer_quick_links", label: "Services", url: "/services", linkType: "internal", sortOrder: 3, enabled: true, openInNewTab: false },
    { id: "footer-about", area: "footer_quick_links", label: "About", url: "/about", linkType: "internal", sortOrder: 4, enabled: true, openInNewTab: false },
    { id: "footer-contact", area: "footer_quick_links", label: "Contact", url: "/contact", linkType: "internal", sortOrder: 5, enabled: true, openInNewTab: false },
    { id: "dept-cardiology", area: "footer_departments", label: "Cardiology", url: "/services", linkType: "internal", sortOrder: 1, enabled: true, openInNewTab: false },
    { id: "dept-dermatology", area: "footer_departments", label: "Dermatology", url: "/services", linkType: "internal", sortOrder: 2, enabled: true, openInNewTab: false },
    { id: "dept-orthopedics", area: "footer_departments", label: "Orthopedics", url: "/services", linkType: "internal", sortOrder: 3, enabled: true, openInNewTab: false },
    { id: "dept-pediatrics", area: "footer_departments", label: "Pediatrics", url: "/services", linkType: "internal", sortOrder: 4, enabled: true, openInNewTab: false },
    { id: "dept-gynecology", area: "footer_departments", label: "Gynecology", url: "/services", linkType: "internal", sortOrder: 5, enabled: true, openInNewTab: false },
  ],
};

export function getCmsSection<TContent>(
  landing: CmsLandingResponse,
  key: CmsLandingSectionKey,
): CmsLandingSection<TContent> {
  const found = landing.sections.find((section) => section.sectionKey === key);
  const fallback = DEFAULT_CMS_LANDING.sections.find(
    (section) => section.sectionKey === key,
  );
  return (found ?? fallback) as CmsLandingSection<TContent>;
}

export const cmsLandingService = {
  getLanding: () => clientApi<CmsLandingResponse>("/cms/landing", { cache: "no-store" }),
  updateSection: async (sectionKey: CmsLandingSectionKey, content: Record<string, unknown>) => {
    const section = await clientApi<CmsLandingSection>(`/cms/landing/sections/${sectionKey}`, {
      method: "PATCH",
      body: JSON.stringify({ content }),
    });
    void revalidateCmsFrontendCache();
    return section;
  },
  updateVisibility: async (sectionKey: CmsLandingSectionKey, enabled: boolean) => {
    const section = await clientApi<CmsLandingSection>(`/cms/landing/sections/${sectionKey}/visibility`, {
      method: "PATCH",
      body: JSON.stringify({ enabled }),
    });
    void revalidateCmsFrontendCache();
    return section;
  },
  updateOrder: async (items: Array<{ sectionKey: CmsLandingSectionKey; sortOrder: number }>) => {
    const landing = await clientApi<CmsLandingResponse>("/cms/landing/sections/order", {
      method: "PATCH",
      body: JSON.stringify({ items }),
    });
    void revalidateCmsFrontendCache();
    return landing;
  },
  getNavigation: () => clientApi<CmsNavigationResponse>("/cms/navigation", { cache: "no-store" }),
};
