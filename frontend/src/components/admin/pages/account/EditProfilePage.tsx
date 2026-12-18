"use client";

import { useRouter } from "next/navigation";
import { useDashboard } from "@/contexts/DashboardContext";
import {
  ArrowLeft,
  Save,
  Camera,
  Mail,
  Phone,
  MapPin,
  Briefcase,
  Globe,
  Clock,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageHeader } from "@/components/admin/layout/PageHeader";
import { useState, useEffect } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useAuth } from "@/contexts/AuthContext";
import { authService } from "@/services/auth.service";
import { MediaManager } from "@/components/admin/ui/MediaManager";
import {
  formatPhoneForInput,
  isOptionalPhoneValidForCurrency,
  normalizeOptionalPhoneForApi,
} from "@/lib/phone-format";
import { toast } from "sonner";

export function EditProfilePage() {
  const router = useRouter();
  const { isHeaderPinned, setIsHeaderPinned } = useDashboard();
  const { user, checkSession } = useAuth();
  const [isSaving, setIsSaving] = useState(false);
  const [isMediaManagerOpen, setIsMediaManagerOpen] = useState(false);

  const [formData, setFormData] = useState({
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    role: "",
    department: "",
    bio: "",
    location: "",
    timezone: "PST (UTC-8)",
    language: "English (US)",
    dateFormat: "MM/DD/YYYY",
    timeFormat: "12-hour",
    avatar: "",
  });

  const getInitials = (firstName: string, lastName: string) => {
    return (
      `${firstName.charAt(0) || ""}${lastName.charAt(0) || ""}`.toUpperCase() ||
      "JS"
    );
  };

  const handleRemovePhoto = () => {
    setFormData((prev) => ({ ...prev, avatar: "" }));
  };

  useEffect(() => {
    if (user) {
      const profile =
        user.profile && typeof user.profile === "object" ? user.profile : {};
      const profileValue = (key: string) => {
        const value = (profile as Record<string, unknown>)[key];
        return typeof value === "string" ? value : "";
      };

      setFormData({
        firstName: profileValue("firstName"),
        lastName: profileValue("lastName"),
        email: user.email || "",
        phone: formatPhoneForInput(profileValue("phoneNumber")),
        role: profileValue("jobRole"),
        department: profileValue("department"),
        bio: profileValue("bio"),
        location: profileValue("location"),
        timezone: profileValue("timezone") || "PST (UTC-8)",
        language: profileValue("language") || "English (US)",
        dateFormat: profileValue("dateFormat") || "MM/DD/YYYY",
        timeFormat: profileValue("timeFormat") || "12-hour",
        avatar: profileValue("avatar"),
      });
    }
  }, [user]);

  const handleInputChange = (field: string, value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  const handleSave = async () => {
    if (!isOptionalPhoneValidForCurrency(formData.phone)) {
      toast.error("Enter a valid phone number");
      return;
    }

    try {
      setIsSaving(true);
      await authService.updateProfile({
        firstName: formData.firstName,
        lastName: formData.lastName,
        phoneNumber: normalizeOptionalPhoneForApi(formData.phone),
        jobRole: formData.role,
        department: formData.department,
        bio: formData.bio,
        location: formData.location,
        timezone: formData.timezone,
        language: formData.language,
        dateFormat: formData.dateFormat,
        timeFormat: formData.timeFormat,
        avatar: formData.avatar,
      });
      await checkSession();
      router.push("/account/profile");
    } catch {
    } finally {
      setIsSaving(false);
    }
  };

  const handleCancel = () => {
    router.push("/account/profile");
  };

  return (
    <>
      <PageHeader
        title="Edit Profile"
        breadcrumbs={[
          {
            label: "Account",
            onClick: () => console.log("Navigate to Account"),
          },
          {
            label: "Profile",
            onClick: () => router.push("/account/profile"),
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
            label: isSaving ? "Saving..." : "Save Changes",
            icon: Save,
            onClick: handleSave,
            variant: "primary",
            disabled: isSaving,
          },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onPinToggle={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black">
          <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
            <div className="flex flex-col md:flex-row md:items-center gap-4">
              <div
                className="relative cursor-pointer"
                onClick={() => setIsMediaManagerOpen(true)}
              >
                <Avatar className="w-24 h-24">
                  {formData.avatar ? (
                    <AvatarImage src={formData.avatar} className="object-cover" />
                  ) : null}
                  <AvatarFallback className="bg-[var(--brand-primary)] text-white text-3xl font-semibold">
                    {getInitials(formData.firstName, formData.lastName)}
                  </AvatarFallback>
                </Avatar>
                <button className="absolute bottom-0 right-0 w-9 h-9 rounded-full bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white flex items-center justify-center border-4 border-white dark:border-black transition-colors">
                  <Camera className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1">
                <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                  Profile Photo
                </h3>
                <p className="text-xs text-gray-600 dark:text-zinc-400 mb-3">
                  Click the camera icon to select a photo from Media Manager.
                </p>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setIsMediaManagerOpen(true)}
                  >
                    Upload Photo
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={handleRemovePhoto}
                    className="text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300"
                  >
                    Remove
                  </Button>
                </div>
              </div>
            </div>
          </div>

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                Basic Information
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Update your personal information and contact details.
              </p>
            </div>
            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <Label htmlFor="firstName" className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                  First Name
                </Label>
                <Input
                  id="firstName"
                  value={formData.firstName}
                  onChange={(e) => handleInputChange("firstName", e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="lastName" className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                  Last Name
                </Label>
                <Input
                  id="lastName"
                  value={formData.lastName}
                  onChange={(e) => handleInputChange("lastName", e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="email" className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                  Email Address
                </Label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 dark:text-zinc-500" />
                  <Input id="email" value={formData.email} disabled className="pl-10" />
                </div>
              </div>
              <div>
                <Label htmlFor="phone" className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                  Phone Number
                </Label>
                <div className="relative">
                  <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 dark:text-zinc-500" />
                  <Input
                    id="phone"
                    value={formData.phone}
                    onChange={(e) =>
                      handleInputChange("phone", formatPhoneForInput(e.target.value))
                    }
                    className="pl-10"
                  />
                </div>
              </div>
              <div>
                <Label htmlFor="role" className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                  Job Role
                </Label>
                <div className="relative">
                  <Briefcase className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 dark:text-zinc-500" />
                  <Input
                    id="role"
                    value={formData.role}
                    onChange={(e) => handleInputChange("role", e.target.value)}
                    className="pl-10"
                  />
                </div>
              </div>
              <div>
                <Label htmlFor="department" className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                  Department
                </Label>
                <Input
                  id="department"
                  value={formData.department}
                  onChange={(e) => handleInputChange("department", e.target.value)}
                />
              </div>
              <div className="md:col-span-2">
                <Label htmlFor="bio" className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                  Bio
                </Label>
                <Textarea
                  id="bio"
                  value={formData.bio}
                  onChange={(e) => handleInputChange("bio", e.target.value)}
                  className="min-h-[100px]"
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
                Manage localization and display preferences.
              </p>
            </div>
            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">Location</Label>
                <div className="relative">
                  <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 dark:text-zinc-500" />
                  <Input
                    value={formData.location}
                    onChange={(e) => handleInputChange("location", e.target.value)}
                    className="pl-10"
                  />
                </div>
              </div>
              <div>
                <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">Timezone</Label>
                <div className="relative">
                  <Clock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 dark:text-zinc-500 z-10" />
                  <Select value={formData.timezone} onValueChange={(value) => handleInputChange("timezone", value)}>
                    <SelectTrigger className="pl-10">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="PST (UTC-8)">PST (UTC-8)</SelectItem>
                      <SelectItem value="MST (UTC-7)">MST (UTC-7)</SelectItem>
                      <SelectItem value="CST (UTC-6)">CST (UTC-6)</SelectItem>
                      <SelectItem value="EST (UTC-5)">EST (UTC-5)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div>
                <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">Language</Label>
                <div className="relative">
                  <Globe className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 dark:text-zinc-500 z-10" />
                  <Select value={formData.language} onValueChange={(value) => handleInputChange("language", value)}>
                    <SelectTrigger className="pl-10">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="English (US)">English (US)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div>
                <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">Date Format</Label>
                <Select value={formData.dateFormat} onValueChange={(value) => handleInputChange("dateFormat", value)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="MM/DD/YYYY">MM/DD/YYYY</SelectItem>
                    <SelectItem value="DD/MM/YYYY">DD/MM/YYYY</SelectItem>
                    <SelectItem value="YYYY-MM-DD">YYYY-MM-DD</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
        </div>
      </div>

      <MediaManager
        open={isMediaManagerOpen}
        onClose={() => setIsMediaManagerOpen(false)}
        allowedType="image"
        selectedFileUrl={formData.avatar}
        onSelect={(file) => {
          setFormData((prev) => ({ ...prev, avatar: file.url }));
        }}
      />
    </>
  );
}
