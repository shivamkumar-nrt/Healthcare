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
import { useState } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { MediaManager } from "@/components/admin/ui/MediaManager";
import {
  formatPhoneForInput,
  isPhoneValidForCurrency,
  normalizePhoneForApi,
} from "@/lib/phone-format";
import { toast } from "sonner";

export function TenantEditProfilePage() {
  const router = useRouter();
  const { isHeaderPinned, setIsHeaderPinned } = useDashboard();

  // Form state - Hospital/Clinic specific
  const [formData, setFormData] = useState({
    organizationName: "City General Hospital",
    email: "admin@citygeneralhospital.com",
    phone: "+91 98765 43210",
    type: "Multi-Specialty Hospital",
    address: "123 Medical Center Dr",
    city: "San Francisco",
    state: "CA",
    zipCode: "94102",
    country: "United States",
    licenseNumber: "HOSP-2025-CA-12345",
    website: "https://citygeneralhospital.com",
    description:
      "Leading multi-specialty hospital providing comprehensive healthcare services to the San Francisco Bay Area.",
    timezone: "PST (UTC-8)",
    language: "English (US)",
    dateFormat: "MM/DD/YYYY",
    timeFormat: "12-hour",
    avatar: "",
  });

  const [isMediaManagerOpen, setIsMediaManagerOpen] = useState(false);

  const handleRemovePhoto = () => {
    setFormData((prev) => ({ ...prev, avatar: "" }));
  };

  const handleInputChange = (field: string, value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  const handleSave = () => {
    if (!isPhoneValidForCurrency(formData.phone)) {
      toast.error("Enter a valid phone number");
      return;
    }

    console.log("Saving organization profile:", {
      ...formData,
      phone: normalizePhoneForApi(formData.phone),
    });
    // Navigate back to profile page after save
    router.push("/account/profile");
  };

  const handleCancel = () => {
    router.push("/account/profile");
  };

  return (
    <>
      {/* Header */}
      <PageHeader
        title="Edit Organization Profile"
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
            label: "Save Changes",
            icon: Save,
            onClick: handleSave,
            variant: "primary",
          },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onPinToggle={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      {/* Content */}
      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        {/* Main Container with Border */}
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black">
          {/* Logo Section */}
          <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
            <div className="flex flex-col md:flex-row md:items-center gap-4">
              <div
                className="relative cursor-pointer"
                onClick={() => setIsMediaManagerOpen(true)}
              >
                <Avatar className="w-24 h-24">
                  {formData.avatar ? (
                    <AvatarImage
                      src={formData.avatar}
                      className="object-cover"
                    />
                  ) : null}
                  <AvatarFallback className="bg-[var(--brand-primary)] text-white text-3xl font-semibold">
                    CGH
                  </AvatarFallback>
                </Avatar>
                <button className="absolute bottom-0 right-0 w-9 h-9 rounded-full bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white flex items-center justify-center border-4 border-white dark:border-black transition-colors">
                  <Camera className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1">
                <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                  Organization Logo
                </h3>
                <p className="text-xs text-gray-600 dark:text-zinc-400 mb-3">
                  Upload your hospital or clinic logo. Recommended size:
                  400x400px
                </p>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="border-gray-200 dark:border-zinc-800"
                    onClick={() => setIsMediaManagerOpen(true)}
                  >
                    Upload New
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300"
                    onClick={handleRemovePhoto}
                  >
                    Remove
                  </Button>
                </div>
              </div>
            </div>
          </div>

          {/* Basic Information Section */}
          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                Basic Information
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Update your organization&apos;s basic details.
              </p>
            </div>
            <div className="grid md:grid-cols-2 gap-4">
              <div className="md:col-span-2">
                <Label
                  htmlFor="organizationName"
                  className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block"
                >
                  Organization Name *
                </Label>
                <Input
                  id="organizationName"
                  value={formData.organizationName}
                  onChange={(e) =>
                    handleInputChange("organizationName", e.target.value)
                  }
                  className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800 text-gray-900 dark:text-white"
                />
              </div>

              <div>
                <Label
                  htmlFor="email"
                  className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block"
                >
                  Email Address *
                </Label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 dark:text-zinc-500" />
                  <Input
                    id="email"
                    type="email"
                    value={formData.email}
                    onChange={(e) => handleInputChange("email", e.target.value)}
                    className="pl-10 bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800 text-gray-900 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <Label
                  htmlFor="phone"
                  className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block"
                >
                  Phone Number *
                </Label>
                <div className="relative">
                  <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 dark:text-zinc-500" />
                  <Input
                    id="phone"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    value={formData.phone}
                    onChange={(e) =>
                      handleInputChange("phone", formatPhoneForInput(e.target.value))
                    }
                    className="pl-10 bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800 text-gray-900 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <Label
                  htmlFor="type"
                  className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block"
                >
                  Organization Type *
                </Label>
                <Select
                  value={formData.type}
                  onValueChange={(value) => handleInputChange("type", value)}
                >
                  <SelectTrigger className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800 text-gray-900 dark:text-white">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-white dark:bg-black border-gray-200 dark:border-zinc-800">
                    <SelectItem value="Multi-Specialty Hospital">
                      Multi-Specialty Hospital
                    </SelectItem>
                    <SelectItem value="General Hospital">
                      General Hospital
                    </SelectItem>
                    <SelectItem value="Specialty Clinic">
                      Specialty Clinic
                    </SelectItem>
                    <SelectItem value="Primary Care Clinic">
                      Primary Care Clinic
                    </SelectItem>
                    <SelectItem value="Urgent Care">Urgent Care</SelectItem>
                    <SelectItem value="Diagnostic Center">
                      Diagnostic Center
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label
                  htmlFor="licenseNumber"
                  className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block"
                >
                  License Number
                </Label>
                <Input
                  id="licenseNumber"
                  value={formData.licenseNumber}
                  onChange={(e) =>
                    handleInputChange("licenseNumber", e.target.value)
                  }
                  className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800 text-gray-900 dark:text-white"
                />
              </div>

              <div>
                <Label
                  htmlFor="website"
                  className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block"
                >
                  Website
                </Label>
                <div className="relative">
                  <Globe className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 dark:text-zinc-500" />
                  <Input
                    id="website"
                    type="url"
                    value={formData.website}
                    onChange={(e) =>
                      handleInputChange("website", e.target.value)
                    }
                    className="pl-10 bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800 text-gray-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="md:col-span-2">
                <Label
                  htmlFor="description"
                  className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block"
                >
                  Description
                </Label>
                <Textarea
                  id="description"
                  value={formData.description}
                  onChange={(e) =>
                    handleInputChange("description", e.target.value)
                  }
                  rows={3}
                  className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800 text-gray-900 dark:text-white resize-none"
                />
              </div>
            </div>
          </div>

          {/* Address Information Section */}
          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                Address Information
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Your organization&apos;s physical location.
              </p>
            </div>
            <div className="grid md:grid-cols-2 gap-4">
              <div className="md:col-span-2">
                <Label
                  htmlFor="address"
                  className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block"
                >
                  Street Address *
                </Label>
                <div className="relative">
                  <MapPin className="absolute left-3 top-3 w-4 h-4 text-gray-400 dark:text-zinc-500" />
                  <Input
                    id="address"
                    value={formData.address}
                    onChange={(e) =>
                      handleInputChange("address", e.target.value)
                    }
                    className="pl-10 bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800 text-gray-900 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <Label
                  htmlFor="city"
                  className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block"
                >
                  City *
                </Label>
                <Input
                  id="city"
                  value={formData.city}
                  onChange={(e) => handleInputChange("city", e.target.value)}
                  className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800 text-gray-900 dark:text-white"
                />
              </div>

              <div>
                <Label
                  htmlFor="state"
                  className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block"
                >
                  State/Province *
                </Label>
                <Input
                  id="state"
                  value={formData.state}
                  onChange={(e) => handleInputChange("state", e.target.value)}
                  className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800 text-gray-900 dark:text-white"
                />
              </div>

              <div>
                <Label
                  htmlFor="zipCode"
                  className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block"
                >
                  ZIP/Postal Code *
                </Label>
                <Input
                  id="zipCode"
                  value={formData.zipCode}
                  onChange={(e) => handleInputChange("zipCode", e.target.value)}
                  className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800 text-gray-900 dark:text-white"
                />
              </div>

              <div>
                <Label
                  htmlFor="country"
                  className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block"
                >
                  Country *
                </Label>
                <Select
                  value={formData.country}
                  onValueChange={(value) => handleInputChange("country", value)}
                >
                  <SelectTrigger className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800 text-gray-900 dark:text-white">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-white dark:bg-black border-gray-200 dark:border-zinc-800">
                    <SelectItem value="United States">United States</SelectItem>
                    <SelectItem value="Canada">Canada</SelectItem>
                    <SelectItem value="United Kingdom">
                      United Kingdom
                    </SelectItem>
                    <SelectItem value="Australia">Australia</SelectItem>
                    <SelectItem value="India">India</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>

          {/* Preferences Section */}
          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                Preferences
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Regional and display preferences.
              </p>
            </div>
            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <Label
                  htmlFor="timezone"
                  className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block"
                >
                  Timezone
                </Label>
                <div className="relative">
                  <Clock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 dark:text-zinc-500" />
                  <Select
                    value={formData.timezone}
                    onValueChange={(value) =>
                      handleInputChange("timezone", value)
                    }
                  >
                    <SelectTrigger className="pl-10 bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800 text-gray-900 dark:text-white">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-white dark:bg-black border-gray-200 dark:border-zinc-800">
                      <SelectItem value="PST (UTC-8)">PST (UTC-8)</SelectItem>
                      <SelectItem value="MST (UTC-7)">MST (UTC-7)</SelectItem>
                      <SelectItem value="CST (UTC-6)">CST (UTC-6)</SelectItem>
                      <SelectItem value="EST (UTC-5)">EST (UTC-5)</SelectItem>
                      <SelectItem value="IST (UTC+5:30)">
                        IST (UTC+5:30)
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div>
                <Label
                  htmlFor="language"
                  className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block"
                >
                  Language
                </Label>
                <Select
                  value={formData.language}
                  onValueChange={(value) =>
                    handleInputChange("language", value)
                  }
                >
                  <SelectTrigger className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800 text-gray-900 dark:text-white">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-white dark:bg-black border-gray-200 dark:border-zinc-800">
                    <SelectItem value="English (US)">English (US)</SelectItem>
                    <SelectItem value="English (UK)">English (UK)</SelectItem>
                    <SelectItem value="Spanish">Spanish</SelectItem>
                    <SelectItem value="French">French</SelectItem>
                    <SelectItem value="German">German</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label
                  htmlFor="dateFormat"
                  className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block"
                >
                  Date Format
                </Label>
                <Select
                  value={formData.dateFormat}
                  onValueChange={(value) =>
                    handleInputChange("dateFormat", value)
                  }
                >
                  <SelectTrigger className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800 text-gray-900 dark:text-white">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-white dark:bg-black border-gray-200 dark:border-zinc-800">
                    <SelectItem value="MM/DD/YYYY">MM/DD/YYYY</SelectItem>
                    <SelectItem value="DD/MM/YYYY">DD/MM/YYYY</SelectItem>
                    <SelectItem value="YYYY-MM-DD">YYYY-MM-DD</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label
                  htmlFor="timeFormat"
                  className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block"
                >
                  Time Format
                </Label>
                <Select
                  value={formData.timeFormat}
                  onValueChange={(value) =>
                    handleInputChange("timeFormat", value)
                  }
                >
                  <SelectTrigger className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800 text-gray-900 dark:text-white">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-white dark:bg-black border-gray-200 dark:border-zinc-800">
                    <SelectItem value="12-hour">12-hour</SelectItem>
                    <SelectItem value="24-hour">24-hour</SelectItem>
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
        onSelect={(file) => setFormData((prev) => ({ ...prev, avatar: file.url }))}
      />
    </>
  );
}
