"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ArrowRight, Building2, Check, Loader2 } from "lucide-react";
import { BrandMark } from "@/components/shared/BrandMark";
import { useTheme } from "@/contexts/ThemeContext";
import {
  buildOnboardingPath,
  onboardingStorage,
  type OnboardingUserData,
} from "@/lib/onboarding-storage";
import { resolveOnboardingResumeRoute, useOnboardingResume } from "@/lib/onboarding-resume";
import {
  formatPhoneForInput,
  isPhoneValidForCurrency,
  normalizePhoneForApi,
} from "@/lib/phone-format";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { fieldForRegisterError } from "@/lib/onboarding-register";
import {
  DEFAULT_TENANT_PASSWORD_POLICY,
  findPasswordPolicyViolation,
} from "@/lib/password-policy";
import { tenantsService } from "@/services/tenants.service";
import { onboardingService } from "@/services/onboarding.service";
import { toast } from "sonner";

type SlugStatus = "idle" | "checking" | "available" | "unavailable";

const RESERVED_SLUGS = new Set(["admin", "www"]);
const SLUG_PATTERN = /^[a-z0-9-]+$/;

const slugify = (value: string): string =>
  value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);

const isSlugManuallyEdited = (savedUser: OnboardingUserData | null): boolean => {
  if (!savedUser?.slug) return false;
  return slugify(savedUser.facilityName) !== slugify(savedUser.slug);
};

const registerSchema = z
  .object({
    facilityName: z.string().trim().min(2, "Hospital/Clinic name is required.").max(120),
    slug: z
      .string()
      .trim()
      .min(2, "Subdomain must be at least 2 characters.")
      .max(60, "Subdomain must be 60 characters or less.")
      .regex(SLUG_PATTERN, "Use lowercase letters, numbers, and hyphens only.")
      .refine((value) => !RESERVED_SLUGS.has(value), "This subdomain is reserved."),
    firstName: z.string().trim().min(1, "First name is required.").max(80),
    lastName: z.string().trim().min(1, "Last name is required.").max(80),
    email: z.string().trim().email("Enter a valid email address."),
    phone: z
      .string()
      .trim()
      .refine((value) => isPhoneValidForCurrency(value), "Enter a valid phone number."),
    // The same policy the server applies, which is the one a new clinic starts with.
    password: z
      .string()
      .max(128, "Password must be 128 characters or less.")
      .superRefine((value, ctx) => {
        const violation = findPasswordPolicyViolation(value, DEFAULT_TENANT_PASSWORD_POLICY);
        if (violation) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: violation });
        }
      }),
    confirmPassword: z.string().min(1, "Confirm password is required."),
  })
  .superRefine((values, ctx) => {
    if (values.password !== values.confirmPassword) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["confirmPassword"],
        message: "Passwords do not match.",
      });
    }
  });

type RegisterFormValues = z.infer<typeof registerSchema>;

const getLocalSlugValidationMessage = (slug: string): string => {
  if (!slug) return "Subdomain is required.";
  if (slug.length < 2) return "Subdomain must be at least 2 characters.";
  if (slug.length > 60) return "Subdomain must be 60 characters or less.";
  if (!SLUG_PATTERN.test(slug)) return "Use lowercase letters, numbers, and hyphens only.";
  if (RESERVED_SLUGS.has(slug)) return "This subdomain is reserved.";
  return "";
};

const RequiredMark = () => <span className="text-red-500 ml-0.5">*</span>;

export default function Register() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { appName } = useTheme();
  const rootDomain = process.env.NEXT_PUBLIC_ROOT_DOMAIN || "your-domain.com";
  const verificationToken = searchParams.get("verificationToken") ?? "";
  const onboardingQueryToken =
    searchParams.get("onboardingToken") ?? searchParams.get("challengeToken");
  const { hasOnboardingToken, loading, resumeData } = useOnboardingResume();
  const [slugManuallyEdited, setSlugManuallyEdited] = useState(false);
  const [loadingRegistrationSession, setLoadingRegistrationSession] =
    useState(Boolean(verificationToken));
  const [slugAvailability, setSlugAvailability] = useState<{
    checking: boolean;
    available: boolean | null;
    message: string;
  }>({
    checking: false,
    available: null,
    message: "",
  });
  const latestSlugCheckRequest = useRef(0);

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    watch,
    setError,
    clearErrors,
    trigger,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    shouldFocusError: true,
    mode: "onChange",
    defaultValues: {
      facilityName: "",
      slug: "",
      firstName: "",
      lastName: "",
      email: "",
      phone: "",
      password: "",
      confirmPassword: "",
    },
  });

  const slugValue = watch("slug");
  const debouncedSlug = useDebouncedValue(slugValue, 450);

  useEffect(() => {
    const normalizedSlug = debouncedSlug.trim();
    const localMessage = getLocalSlugValidationMessage(normalizedSlug);
    if (!normalizedSlug || localMessage) {
      setSlugAvailability({
        checking: false,
        available: null,
        message: "",
      });
      return;
    }

    const requestId = latestSlugCheckRequest.current + 1;
    latestSlugCheckRequest.current = requestId;

    setSlugAvailability({
      checking: true,
      available: null,
      message: "",
    });

    void tenantsService
      .checkSlugAvailability(normalizedSlug)
      .then((available) => {
        if (latestSlugCheckRequest.current !== requestId) return;
        if (available) {
          clearErrors("slug");
        } else {
          setError("slug", {
            type: "manual",
            message: "Subdomain is already taken.",
          });
        }
        setSlugAvailability({
          checking: false,
          available,
          message: available ? "Subdomain is available." : "Subdomain is already taken.",
        });
      })
      .catch(() => {
        if (latestSlugCheckRequest.current !== requestId) return;
        setError("slug", {
          type: "manual",
          message: "Unable to verify subdomain right now.",
        });
        setSlugAvailability({
          checking: false,
          available: false,
          message: "Unable to verify subdomain right now.",
        });
      });
  }, [clearErrors, debouncedSlug, setError]);

  const slugStatus: SlugStatus = useMemo(() => {
    if (!slugValue) return "idle";
    if (errors.slug) return "unavailable";
    if (slugAvailability.checking) return "checking";
    if (slugAvailability.available === true) return "available";
    if (slugAvailability.available === false) return "unavailable";
    return "idle";
  }, [errors.slug, slugAvailability.available, slugAvailability.checking, slugValue]);

  const slugMessage = useMemo(() => {
    if (!slugValue) return "";
    if (errors.slug?.message) return errors.slug.message;
    return slugAvailability.message;
  }, [errors.slug?.message, slugAvailability.message, slugValue]);

  const facilityRegister = register("facilityName");
  const slugRegister = register("slug");
  const phoneRegister = register("phone", {
    onChange: (event) => {
      event.target.value = formatPhoneForInput(event.target.value);
    },
  });

  useEffect(() => {
    if (!verificationToken && !onboardingQueryToken) {
      onboardingStorage.clear();
    }
  }, [onboardingQueryToken, verificationToken]);

  useEffect(() => {
    if (!verificationToken) {
      setLoadingRegistrationSession(false);
      return;
    }

    let active = true;
    setLoadingRegistrationSession(true);

    void onboardingService
      .getRegistrationSession({ verificationToken })
      .then((response) => {
        if (!active) {
          return;
        }

        if (response.emailVerified && response.onboardingToken) {
          router.replace(
            buildOnboardingPath("/onboarding/select-plan", {
              onboardingToken: response.onboardingToken,
            }),
          );
          return;
        }

        setSlugManuallyEdited(
          isSlugManuallyEdited(response.registration as OnboardingUserData),
        );
        reset({
          facilityName: response.registration.facilityName,
          slug: response.registration.slug,
          firstName: response.registration.firstName,
          lastName: response.registration.lastName,
          email: response.registration.email,
          phone: formatPhoneForInput(response.registration.phone),
          password: "",
          confirmPassword: "",
        });
      })
      .catch((error) => {
        if (!active) {
          return;
        }

        toast.error(
          error instanceof Error
            ? error.message
            : "Failed to restore onboarding session",
        );
        router.replace("/onboarding/register");
      })
      .finally(() => {
        if (active) {
          setLoadingRegistrationSession(false);
        }
      });

    return () => {
      active = false;
    };
  }, [reset, router, verificationToken]);

  const onSubmit = async (values: RegisterFormValues) => {
    if (slugStatus !== "available") {
      setError("slug", {
        type: "manual",
        message: "Please use an available subdomain before continuing.",
      });
      return;
    }

    const userData: OnboardingUserData = {
      facilityName: values.facilityName.trim(),
      slug: values.slug.trim().toLowerCase(),
      firstName: values.firstName.trim(),
      lastName: values.lastName.trim(),
      email: values.email.trim().toLowerCase(),
      phone: normalizePhoneForApi(values.phone),
    };
    try {
      const response = await onboardingService.initiateRegistration({
        facilityName: userData.facilityName,
        slug: userData.slug,
        firstName: userData.firstName,
        lastName: userData.lastName,
        email: userData.email,
        phone: userData.phone,
        password: values.password,
      });

      const params = new URLSearchParams({
        verificationToken: response.verificationToken,
      });
      router.push(`/onboarding/verify-email?${params.toString()}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to start onboarding";
      const field = fieldForRegisterError(message);
      if (field) {
        setError(field, { type: "server", message }, { shouldFocus: true });
        if (field === "slug") {
          setSlugAvailability({ checking: false, available: false, message });
        }
        return;
      }
      toast.error(message);
    }
  };

  useEffect(() => {
    if (!hasOnboardingToken || loading || !resumeData) {
      return;
    }

    const targetPath = resolveOnboardingResumeRoute(resumeData.currentStep);
    if (targetPath !== "/onboarding/register") {
      router.replace(targetPath);
    }
  }, [hasOnboardingToken, loading, resumeData, router]);

  if ((hasOnboardingToken && loading) || loadingRegistrationSession) {
    return null;
  }

  return (
    <div className="min-h-screen bg-linear-to-b from-white to-gray-50 dark:from-black dark:to-zinc-950">
      <div className="border-b border-gray-200 dark:border-zinc-800 bg-white dark:bg-black">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <BrandMark className="w-8 h-8" />
              <span className="text-xl font-bold text-gray-900 dark:text-white">{appName}</span>
            </div>
            <div className="text-sm text-gray-600 dark:text-zinc-400">
              Already have an account?{" "}
              <button
                onClick={() => router.push("/login")}
                className="text-primary hover:underline font-medium"
              >
                Sign in
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="flex items-center justify-between mb-12">
          <div className="flex items-center gap-2 flex-1">
            <div className="w-10 h-10 rounded-full bg-primary text-white flex items-center justify-center font-semibold">
              1
            </div>
            <div className="flex-1 h-1 bg-gray-200 dark:bg-zinc-800"></div>
          </div>
          <div className="flex items-center gap-2 flex-1">
            <div className="w-10 h-10 rounded-full bg-gray-200 dark:bg-zinc-800 text-gray-500 dark:text-zinc-500 flex items-center justify-center font-semibold">
              2
            </div>
            <div className="flex-1 h-1 bg-gray-200 dark:bg-zinc-800"></div>
          </div>
          <div className="flex items-center gap-2 flex-1">
            <div className="w-10 h-10 rounded-full bg-gray-200 dark:bg-zinc-800 text-gray-500 dark:text-zinc-500 flex items-center justify-center font-semibold">
              3
            </div>
            <div className="flex-1 h-1 bg-gray-200 dark:bg-zinc-800"></div>
          </div>
          <div className="flex items-center gap-2 flex-1">
            <div className="w-10 h-10 rounded-full bg-gray-200 dark:bg-zinc-800 text-gray-500 dark:text-zinc-500 flex items-center justify-center font-semibold">
              4
            </div>
            <div className="flex-1 h-1 bg-gray-200 dark:bg-zinc-800"></div>
          </div>
          <div className="w-10 h-10 rounded-full bg-gray-200 dark:bg-zinc-800 text-gray-500 dark:text-zinc-500 flex items-center justify-center font-semibold">
            5
          </div>
        </div>

        <div className="text-right text-sm text-gray-600 dark:text-zinc-400 mb-4">Step 1 of 5</div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="lg:col-span-2">
            <Card className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800">
              <CardHeader>
                <CardTitle className="text-2xl text-gray-900 dark:text-white">Create Your Account</CardTitle>
                <CardDescription className="text-gray-600 dark:text-zinc-400">
                  Start your journey with {appName} hospital management system
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
                  <div>
                    <h3 className="text-lg font-semibold mb-4 text-gray-900 dark:text-white">Facility Information</h3>
                    <div className="space-y-4">
                      <div>
                        <Label htmlFor="facilityName" className="text-gray-900 dark:text-white">
                          Hospital/Clinic Name
                          <RequiredMark />
                        </Label>
                        <Input
                          id="facilityName"
                          placeholder="City General Hospital"
                          className="mt-1.5"
                          {...facilityRegister}
                          onChange={(event) => {
                            facilityRegister.onChange(event);
                            if (!slugManuallyEdited) {
                              const nextSlug = slugify(event.target.value);
                              setValue("slug", nextSlug, { shouldDirty: true, shouldValidate: true });
                              void trigger("slug");
                            }
                          }}
                        />
                        {errors.facilityName ? (
                          <p className="mt-1 text-xs text-red-500">{errors.facilityName.message}</p>
                        ) : null}
                      </div>
                      <div>
                        <Label htmlFor="slug" className="text-gray-900 dark:text-white">
                          Subdomain
                          <RequiredMark />
                        </Label>
                        <div className="relative mt-1.5">
                          <Input
                            id="slug"
                            placeholder="city-general"
                            className="mt-1.5 pr-10"
                            {...slugRegister}
                            onChange={(event) => {
                              const normalized = slugify(event.target.value);
                              setSlugManuallyEdited(Boolean(normalized));
                              setValue("slug", normalized, {
                                shouldDirty: true,
                                shouldTouch: true,
                                shouldValidate: true,
                              });
                            }}
                          />
                          <div className="absolute right-3 top-1/2 -translate-y-1/2">
                            {slugStatus === "checking" && (
                              <Loader2 className="w-4 h-4 animate-spin text-gray-500" />
                            )}
                            {slugStatus === "available" && (
                              <Check className="w-4 h-4 text-green-600 dark:text-green-500" />
                            )}
                          </div>
                        </div>
                        <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">
                          Your URL: {slugValue || "your-clinic"}.{rootDomain}
                        </p>
                        {slugStatus === "checking" ? (
                          <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">
                            Checking subdomain availability...
                          </p>
                        ) : null}
                        {slugMessage ? (
                          <p
                            className={`mt-1 text-xs ${
                              slugStatus === "available"
                                ? "text-green-600 dark:text-green-500"
                                : "text-red-500"
                            }`}
                          >
                            {slugMessage}
                          </p>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  <div>
                    <h3 className="text-lg font-semibold mb-4 text-gray-900 dark:text-white">Personal Information</h3>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <Label htmlFor="firstName" className="text-gray-900 dark:text-white">
                          First Name
                          <RequiredMark />
                        </Label>
                        <Input id="firstName" placeholder="John" {...register("firstName")} className="mt-1.5" />
                        {errors.firstName ? (
                          <p className="mt-1 text-xs text-red-500">{errors.firstName.message}</p>
                        ) : null}
                      </div>
                      <div>
                        <Label htmlFor="lastName" className="text-gray-900 dark:text-white">
                          Last Name
                          <RequiredMark />
                        </Label>
                        <Input id="lastName" placeholder="Doe" {...register("lastName")} className="mt-1.5" />
                        {errors.lastName ? (
                          <p className="mt-1 text-xs text-red-500">{errors.lastName.message}</p>
                        ) : null}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-4 mt-4">
                      <div>
                        <Label htmlFor="email" className="text-gray-900 dark:text-white">
                          Email Address
                          <RequiredMark />
                        </Label>
                        <Input
                          id="email"
                          type="email"
                          placeholder="john@hospital.com"
                          {...register("email")}
                          className="mt-1.5"
                        />
                        {errors.email ? (
          <p className="mt-1 text-xs text-red-500">{errors.email.message}</p>
                        ) : null}
                      </div>
                      <div>
                        <Label htmlFor="phone" className="text-gray-900 dark:text-white">
                          Phone Number
                          <RequiredMark />
                        </Label>
                        <Input
                          id="phone"
                          type="tel"
                          placeholder="+91 98765 43210"
                          inputMode="tel"
                          autoComplete="tel"
                          {...phoneRegister}
                          className="mt-1.5"
                        />
                        {errors.phone ? (
                          <p className="mt-1 text-xs text-red-500">{errors.phone.message}</p>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  <div>
                    <h3 className="text-lg font-semibold mb-4 text-gray-900 dark:text-white">Security</h3>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <Label htmlFor="password" className="text-gray-900 dark:text-white">
                          Password
                          <RequiredMark />
                        </Label>
                        <PasswordInput
                          id="password"
                          placeholder="********"
                          {...register("password")}
                          className="mt-1.5"
                        />
                        {errors.password ? (
                          <p className="mt-1 text-xs text-red-500">{errors.password.message}</p>
                        ) : null}
                      </div>
                      <div>
                        <Label htmlFor="confirmPassword" className="text-gray-900 dark:text-white">
                          Confirm Password
                          <RequiredMark />
                        </Label>
                        <PasswordInput
                          id="confirmPassword"
                          placeholder="********"
                          {...register("confirmPassword")}
                          className="mt-1.5"
                        />
                        {errors.confirmPassword ? (
                          <p className="mt-1 text-xs text-red-500">{errors.confirmPassword.message}</p>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  <div className="pt-4">
                    <Button
                      type="submit"
                      disabled={slugStatus !== "available" || isSubmitting}
                      className="w-full bg-primary hover:bg-primary-hover text-white py-6 text-lg font-semibold"
                    >
                      Continue to Email Verification
                      <ArrowRight className="ml-2 w-5 h-5" />
                    </Button>
                    <p className="text-xs text-center text-gray-500 dark:text-zinc-500 mt-4">
                      By creating an account, you agree to our Terms of Service and Privacy Policy
                    </p>
                  </div>
                </form>
              </CardContent>
            </Card>
          </div>

          <div className="space-y-6">
            <Card className="bg-gradient-to-br from-primary/10 to-purple-500/10 border-primary/20">
              <CardHeader>
                <Building2 className="w-12 h-12 text-primary mb-2" />
                <CardTitle className="text-gray-900 dark:text-white">Why {appName}?</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="space-y-3">
                  <li className="flex items-start gap-2">
                    <Check className="w-5 h-5 text-primary flex-shrink-0 mt-0.5" />
                    <span className="text-sm text-gray-700 dark:text-zinc-300">AI-powered prescription recommendations</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-5 h-5 text-primary flex-shrink-0 mt-0.5" />
                    <span className="text-sm text-gray-700 dark:text-zinc-300">Complete patient management system</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-5 h-5 text-primary flex-shrink-0 mt-0.5" />
                    <span className="text-sm text-gray-700 dark:text-zinc-300">HIPAA compliant & secure</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-5 h-5 text-primary flex-shrink-0 mt-0.5" />
                    <span className="text-sm text-gray-700 dark:text-zinc-300">24/7 customer support</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-5 h-5 text-primary flex-shrink-0 mt-0.5" />
                    <span className="text-sm text-gray-700 dark:text-zinc-300">Real-time analytics & insights</span>
                  </li>
                </ul>
              </CardContent>
            </Card>

            <Card className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800">
              <CardContent className="pt-6">
                <p className="text-sm text-gray-600 dark:text-zinc-400 mb-4">Need help getting started?</p>
                <Button
                  variant="outline"
                  className="w-full border-gray-300 dark:border-zinc-700"
                  onClick={() => window.open("mailto:support@klinivate.com")}
                >
                  Contact Support
                </Button>
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}
