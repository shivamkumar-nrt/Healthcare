"use client";

import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm } from "react-hook-form";
import {
  ArrowLeft,
  Camera,
  Clock,
  Globe,
  Mail,
  Phone,
  Save,
} from "lucide-react";
import { toast } from "sonner";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useTenantPhoneCurrency } from "@/hooks/use-tenant-phone-currency";
import {
  formatPhoneForInput,
  isOptionalPhoneValidForCurrency,
  normalizeOptionalPhoneForApi,
} from "@/lib/phone-format";
import {
  authService,
  type AuthUpdateProfileRequest,
  type AuthUserProfile,
} from "@/services/auth.service";

const profileSchema = z.object({
  firstName: z.string().trim().min(1, "First name is required").max(100),
  lastName: z.string().trim().min(1, "Last name is required").max(100),
  email: z.string().email(),
  phoneNumber: z.string().trim().max(40).optional().or(z.literal("")),
  jobRole: z.string().trim().max(120).optional().or(z.literal("")),
  department: z.string().trim().max(120).optional().or(z.literal("")),
  bio: z.string().trim().max(1000).optional().or(z.literal("")),
  timezone: z.string().trim().max(120).optional().or(z.literal("")),
  language: z.string().trim().max(120).optional().or(z.literal("")),
  dateFormat: z.string().trim().max(40).optional().or(z.literal("")),
  timeFormat: z.string().trim().max(40).optional().or(z.literal("")),
  avatar: z
    .string()
    .trim()
    .max(3_000_000, "Profile photo is too large. Use an image under 2 MB.")
    .optional()
    .or(z.literal("")),
});

type ProfileFormValues = z.infer<typeof profileSchema>;

const AVATAR_MAX_BYTES = 2 * 1024 * 1024;

const emptyValues: ProfileFormValues = {
  firstName: "",
  lastName: "",
  email: "",
  phoneNumber: "",
  jobRole: "",
  department: "",
  bio: "",
  timezone: "",
  language: "",
  dateFormat: "",
  timeFormat: "",
  avatar: "",
};

const departmentOptions = [
  "Administration",
  "Medical",
  "Nursing",
  "Finance",
  "IT",
  "HR",
  "Operations",
];

function avatarText(profile: AuthUserProfile | null) {
  const first = profile?.profile?.firstName?.[0] || "";
  const last = profile?.profile?.lastName?.[0] || "";
  return (
    `${first}${last}`.trim().toUpperCase() ||
    profile?.email.slice(0, 2).toUpperCase() ||
    "U"
  );
}

function toFormValues(profile: AuthUserProfile): ProfileFormValues {
  return {
    firstName: profile.profile?.firstName || "",
    lastName: profile.profile?.lastName || "",
    email: profile.email,
    phoneNumber: formatPhoneForInput(profile.profile?.phoneNumber),
    jobRole: profile.profile?.jobRole || "",
    department: profile.profile?.department || "",
    bio: profile.profile?.bio || "",
    timezone: profile.profile?.timezone || "",
    language: profile.profile?.language || "",
    dateFormat: profile.profile?.dateFormat || "",
    timeFormat: profile.profile?.timeFormat || "",
    avatar: profile.profile?.avatar || "",
  };
}

function toPayload(values: ProfileFormValues): AuthUpdateProfileRequest {
  return {
    firstName: values.firstName.trim(),
    lastName: values.lastName.trim(),
    phoneNumber: normalizeOptionalPhoneForApi(values.phoneNumber, "INR"),
    jobRole: values.jobRole?.trim() || undefined,
    department: values.department?.trim() || undefined,
    bio: values.bio?.trim() || undefined,
    timezone: values.timezone?.trim() || undefined,
    language: values.language?.trim() || undefined,
    dateFormat: values.dateFormat?.trim() || undefined,
    timeFormat: values.timeFormat?.trim() || undefined,
    avatar: values.avatar?.trim() || "",
  };
}

function readImageAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Failed to read profile image"));
    reader.readAsDataURL(file);
  });
}

function mapServerError(
  message: string,
  setError: ReturnType<typeof useForm<ProfileFormValues>>["setError"],
) {
  const lowered = message.toLowerCase();
  if (lowered.includes("first")) {
    setError("firstName", { type: "server", message });
    return true;
  }
  if (lowered.includes("last")) {
    setError("lastName", { type: "server", message });
    return true;
  }
  if (lowered.includes("phone")) {
    setError("phoneNumber", { type: "server", message });
    return true;
  }
  return false;
}

export function TenantEditProfilePage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const phoneCurrency = useTenantPhoneCurrency();
  const [profile, setProfile] = useState<AuthUserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<ProfileFormValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: emptyValues,
  });
  const phoneNumberRegister = register("phoneNumber", {
    onChange: (event) => {
      event.target.value = formatPhoneForInput(
        event.target.value,
        phoneCurrency,
      );
    },
  });
  const avatarValue = watch("avatar");

  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        const data = await authService.getProfile();
        setProfile(data);
        reset(toFormValues(data));
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to load profile",
        );
      } finally {
        setLoading(false);
      }
    };

    void load();
  }, [reset]);

  const handleCancel = () => navigateTo("/account/profile");

  const handleAvatarUpload = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Select an image file");
      return;
    }
    // Larger photos used to fail the form check silently, so Save did nothing.
    if (file.size > AVATAR_MAX_BYTES) {
      toast.error("Profile photo must be under 2 MB");
      return;
    }

    try {
      const dataUrl = await readImageAsDataUrl(file);
      setValue("avatar", dataUrl, { shouldDirty: true, shouldValidate: true });
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to read profile image",
      );
    }
  };

  const handleRemoveAvatar = () => {
    setValue("avatar", "", { shouldDirty: true, shouldValidate: true });
    if (avatarInputRef.current) {
      avatarInputRef.current.value = "";
    }
  };

  const onSubmit = async (values: ProfileFormValues) => {
    if (!isOptionalPhoneValidForCurrency(values.phoneNumber, phoneCurrency)) {
      setError("phoneNumber", {
        type: "manual",
        message: "Enter a valid phone number",
      });
      toast.error("Enter a valid phone number");
      return;
    }

    try {
      const updated = await authService.updateProfile(toPayload(values));
      setProfile(updated);
      reset(toFormValues(updated));
      toast.success("Profile updated successfully");
      navigateTo("/account/profile");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to update profile";
      if (!mapServerError(message, setError)) {
        toast.error(message);
      }
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-[60vh]">
        <Clock className="w-6 h-6 animate-pulse text-[var(--brand-primary)]" />
      </div>
    );
  }

  return (
    <>
      <PageHeader
        title="Edit Profile"
        breadcrumbs={[
          {
            label: "My Profile",
            onClick: () => navigateTo("/account/profile"),
          },
          { label: "Edit" },
        ]}
        actions={[
          {
            label: "Cancel",
            icon: ArrowLeft,
            onClick: handleCancel,
            variant: "outline",
          },
          {
            label: "Save Changes",
            icon: Save,
            onClick: handleSubmit(onSubmit),
            variant: "primary",
            disabled: isSubmitting,
          },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <form
          onSubmit={handleSubmit(onSubmit)}
          className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black"
        >
          <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
            <div className="flex flex-col md:flex-row md:items-center gap-4">
              <div className="relative">
                <Avatar className="w-24 h-24">
                  {avatarValue ? (
                    <AvatarImage src={avatarValue} className="object-cover" />
                  ) : null}
                  <AvatarFallback className="bg-[var(--brand-primary)] text-white text-3xl font-semibold">
                    {avatarText(profile)}
                  </AvatarFallback>
                </Avatar>
                <button
                  type="button"
                  className="absolute bottom-0 right-0 w-9 h-9 rounded-full bg-[var(--brand-primary)] text-white flex items-center justify-center border-4 border-white dark:border-black"
                  onClick={() => avatarInputRef.current?.click()}
                >
                  <Camera className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1">
                <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                  Profile Photo
                </h3>
                <p className="text-xs text-gray-600 dark:text-zinc-400 mb-3">
                  Upload a profile picture. Recommended size: 400x400px.
                </p>
                <div className="flex gap-2">
                  <input
                    ref={avatarInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(event) =>
                      void handleAvatarUpload(event.target.files?.[0])
                    }
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="border-gray-200 dark:border-zinc-800"
                    onClick={() => avatarInputRef.current?.click()}
                  >
                    Upload New
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="text-red-600 dark:text-red-400"
                    onClick={handleRemoveAvatar}
                    disabled={!avatarValue}
                  >
                    Remove
                  </Button>
                </div>
                {errors.avatar?.message ? (
                  <p className="mt-2 text-xs text-red-600 dark:text-red-400">
                    {errors.avatar.message}
                  </p>
                ) : null}
              </div>
            </div>
          </div>

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                Personal Information
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Update your personal details.
              </p>
            </div>
            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                  First Name *
                </Label>
                <Input {...register("firstName")} />
                {errors.firstName?.message && (
                  <p className="mt-1 text-xs text-red-500">
                    {errors.firstName.message}
                  </p>
                )}
              </div>
              <div>
                <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                  Last Name *
                </Label>
                <Input {...register("lastName")} />
                {errors.lastName?.message && (
                  <p className="mt-1 text-xs text-red-500">
                    {errors.lastName.message}
                  </p>
                )}
              </div>
              <div>
                <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                  Email Address
                </Label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <Input {...register("email")} className="pl-10" disabled />
                </div>
              </div>
              <div>
                <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                  Phone Number
                </Label>
                <div className="relative">
                  <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <Input
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    {...phoneNumberRegister}
                    className="pl-10"
                  />
                </div>
                {errors.phoneNumber?.message && (
                  <p className="mt-1 text-xs text-red-500">
                    {errors.phoneNumber.message}
                  </p>
                )}
              </div>
              <div className="md:col-span-2">
                <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                  Bio
                </Label>
                <Textarea
                  {...register("bio")}
                  rows={3}
                  placeholder="Tell us a bit about yourself..."
                />
              </div>
            </div>
          </div>

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                Role & Position
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Your designation and department details.
              </p>
            </div>
            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                  Designation
                </Label>
                <Input {...register("jobRole")} />
              </div>
              <div>
                <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                  Department
                </Label>
                <Controller
                  control={control}
                  name="department"
                  render={({ field }) => {
                    const value = field.value?.trim() || "none";
                    const dynamicOption =
                      field.value &&
                      field.value !== "none" &&
                      !departmentOptions.includes(field.value)
                        ? field.value
                        : null;

                    return (
                      <Select
                        value={value}
                        onValueChange={(nextValue) =>
                          field.onChange(nextValue === "none" ? "" : nextValue)
                        }
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">Not set</SelectItem>
                          {dynamicOption ? (
                            <SelectItem value={dynamicOption}>
                              {dynamicOption}
                            </SelectItem>
                          ) : null}
                          {departmentOptions.map((option) => (
                            <SelectItem key={option} value={option}>
                              {option}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    );
                  }}
                />
              </div>
            </div>
          </div>

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                Preferences
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Your regional and display preferences.
              </p>
            </div>
            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                  Timezone
                </Label>
                <div className="relative">
                  <Clock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <Controller
                    control={control}
                    name="timezone"
                    render={({ field }) => (
                      <Select
                        value={field.value || "none"}
                        onValueChange={(value) =>
                          field.onChange(value === "none" ? "" : value)
                        }
                      >
                        <SelectTrigger className="pl-10">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">Not set</SelectItem>
                          <SelectItem value="IST (UTC+5:30)">
                            IST (UTC+5:30)
                          </SelectItem>
                          <SelectItem value="PST (UTC-8)">
                            PST (UTC-8)
                          </SelectItem>
                          <SelectItem value="EST (UTC-5)">
                            EST (UTC-5)
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  />
                </div>
              </div>
              <div>
                <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                  Language
                </Label>
                <div className="relative">
                  <Globe className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <Controller
                    control={control}
                    name="language"
                    render={({ field }) => (
                      <Select
                        value={field.value || "none"}
                        onValueChange={(value) =>
                          field.onChange(value === "none" ? "" : value)
                        }
                      >
                        <SelectTrigger className="pl-10">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">Not set</SelectItem>
                          <SelectItem value="English (India)">
                            English (India)
                          </SelectItem>
                          <SelectItem value="English (US)">
                            English (US)
                          </SelectItem>
                          <SelectItem value="Hindi">Hindi</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  />
                </div>
              </div>
              <div>
                <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                  Date Format
                </Label>
                <Controller
                  control={control}
                  name="dateFormat"
                  render={({ field }) => (
                    <Select
                      value={field.value || "none"}
                      onValueChange={(value) =>
                        field.onChange(value === "none" ? "" : value)
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">Not set</SelectItem>
                        <SelectItem value="DD/MM/YYYY">DD/MM/YYYY</SelectItem>
                        <SelectItem value="MM/DD/YYYY">MM/DD/YYYY</SelectItem>
                        <SelectItem value="YYYY-MM-DD">YYYY-MM-DD</SelectItem>
                      </SelectContent>
                    </Select>
                  )}
                />
              </div>
              <div>
                <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                  Time Format
                </Label>
                <Controller
                  control={control}
                  name="timeFormat"
                  render={({ field }) => (
                    <Select
                      value={field.value || "none"}
                      onValueChange={(value) =>
                        field.onChange(value === "none" ? "" : value)
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">Not set</SelectItem>
                        <SelectItem value="12-hour">12-hour</SelectItem>
                        <SelectItem value="24-hour">24-hour</SelectItem>
                      </SelectContent>
                    </Select>
                  )}
                />
              </div>
            </div>
          </div>
          <button type="submit" className="hidden" aria-hidden="true" />
        </form>
      </div>
    </>
  );
}
