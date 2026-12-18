"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import type { ColumnDef } from "@tanstack/react-table";
import QRCode from "qrcode";
import {
  Activity,
  AlertCircle,
  Briefcase,
  Calendar,
  Camera,
  CheckCircle2,
  Clock,
  Edit,
  Eye,
  EyeOff,
  Globe,
  Key,
  Mail,
  Monitor,
  Phone,
  Shield,
  Smartphone,
  User,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { AppModal } from "@/components/admin/ui/AppModal";
import { UserDisplayPreferenceCard } from "@/components/tenant/features/account/UserDisplayPreferenceCard";
import { RoleChangeRequestSection } from "@/components/tenant/features/account/RoleChangeRequestSection";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  authService,
  type AuthSession,
  type AuthUserProfile,
} from "@/services/auth.service";
import { usePasswordPolicy } from "@/hooks/use-password-policy";
import { describePasswordPolicy } from "@/lib/password-policy";
import { resolveStaffAuthErrorField } from "@/lib/staff-auth-forms";
import {
  buildProfileActivityRows,
  buildTenantPasswordSchema,
  formatProfileDate,
  formatProfileDateTime,
  tenantAuthenticatorSchema,
  toProfileSessionRows,
  type ProfileActivityRow as ActivityRow,
  type ProfileSessionRow as SessionRow,
  type TenantAuthenticatorFormValues,
  type TenantPasswordFormValues,
} from "./tenantProfile.helpers";
import { confirmAction } from "@/components/ui/confirm-dialog";

const emptyPasswordValues: TenantPasswordFormValues = {
  currentPassword: "",
  newPassword: "",
  confirmPassword: "",
};

const emptyAuthenticatorValues: TenantAuthenticatorFormValues = {
  code: "",
};

function fullName(profile: AuthUserProfile) {
  const first = profile.profile?.firstName?.trim() || "";
  const last = profile.profile?.lastName?.trim() || "";
  return `${first} ${last}`.trim() || profile.email;
}

function avatarText(profile: AuthUserProfile) {
  const first = profile.profile?.firstName?.[0] || "";
  const last = profile.profile?.lastName?.[0] || "";
  return (
    `${first}${last}`.trim().toUpperCase() ||
    profile.email.slice(0, 2).toUpperCase()
  );
}

function passwordChangedTimestamp(profile: AuthUserProfile) {
  return profile.passwordChangedAt
    ? formatProfileDateTime(profile.passwordChangedAt)
    : "Not recorded";
}

export function TenantProfilePage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const [activeTab, setActiveTab] = useState("overview");
  const [profile, setProfile] = useState<AuthUserProfile | null>(null);
  const [authenticatorEnabled, setAuthenticatorEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [isAuthenticatorModalOpen, setIsAuthenticatorModalOpen] =
    useState(false);
  const [isAuthenticatorInitLoading, setIsAuthenticatorInitLoading] =
    useState(false);
  const [isAuthenticatorSaving, setIsAuthenticatorSaving] = useState(false);
  const [isDisablingAuthenticator, setIsDisablingAuthenticator] =
    useState(false);
  const [authenticatorSecret, setAuthenticatorSecret] = useState("");
  const [authenticatorOtpUri, setAuthenticatorOtpUri] = useState("");
  const [authenticatorQr, setAuthenticatorQr] = useState("");
  const [showManualSetup, setShowManualSetup] = useState(false);
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [passwordLastChangedText, setPasswordLastChangedText] = useState("");
  const [sessions, setSessions] = useState<AuthSession[]>([]);
  const [sessionsError, setSessionsError] = useState<string | null>(null);
  const [revokingSessionId, setRevokingSessionId] = useState<string | null>(
    null,
  );
  const { policy: passwordPolicy } = usePasswordPolicy();
  const passwordSchema = useMemo(
    () => buildTenantPasswordSchema(passwordPolicy),
    [passwordPolicy],
  );

  const passwordForm = useForm<TenantPasswordFormValues>({
    resolver: zodResolver(passwordSchema),
    defaultValues: emptyPasswordValues,
  });

  const authenticatorForm = useForm<TenantAuthenticatorFormValues>({
    resolver: zodResolver(tenantAuthenticatorSchema),
    defaultValues: emptyAuthenticatorValues,
  });

  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        const [profileData, authenticator] = await Promise.all([
          authService.getProfile(),
          authService.getAuthenticatorStatus(),
        ]);
        setProfile(profileData);
        setAuthenticatorEnabled(authenticator.enabled);
        setPasswordLastChangedText(
          profileData.passwordChangedAt
            ? `Last changed ${formatProfileDate(profileData.passwordChangedAt)}`
            : "Last change not recorded",
        );
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to load profile",
        );
      } finally {
        setLoading(false);
      }
    };

    void load();
    void loadSessions();
  }, []);

  async function loadSessions() {
    try {
      const result = await authService.listMySessions(1, 50);
      setSessions(result.data);
      setSessionsError(null);
    } catch (error) {
      setSessionsError(
        error instanceof Error ? error.message : "Failed to load sessions",
      );
    }
  }

  const handleRevokeSession = async (sessionId: string) => {
    if (
      !(await confirmAction({
        title: "Sign this device out?",
        description: "That device has to sign in again to continue.",
        confirmLabel: "Sign out",
      }))
    )
      return;
    try {
      setRevokingSessionId(sessionId);
      await authService.revokeMySession(sessionId);
      toast.success("Session signed out");
      await loadSessions();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to sign out session",
      );
    } finally {
      setRevokingSessionId(null);
    }
  };

  const openAuthenticatorModal = async () => {
    try {
      setIsAuthenticatorInitLoading(true);
      authenticatorForm.reset(emptyAuthenticatorValues);
      setShowManualSetup(false);
      const data = await authService.startAuthenticatorChange();
      setAuthenticatorSecret(data.secret);
      setAuthenticatorOtpUri(data.otpauthUri);
      const qr = await QRCode.toDataURL(data.otpauthUri, {
        width: 220,
        margin: 1,
      });
      setAuthenticatorQr(qr);
      setIsAuthenticatorModalOpen(true);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to initialize authenticator setup",
      );
    } finally {
      setIsAuthenticatorInitLoading(false);
    }
  };

  const handleAuthenticatorSubmit = authenticatorForm.handleSubmit(
    async (values) => {
      try {
        setIsAuthenticatorSaving(true);
        await authService.verifyAuthenticatorChange({ code: values.code });
        setAuthenticatorEnabled(true);
        setIsAuthenticatorModalOpen(false);
        authenticatorForm.reset(emptyAuthenticatorValues);
        toast.success("Authenticator app updated successfully");
      } catch (error) {
        authenticatorForm.setError("code", {
          type: "server",
          message:
            error instanceof Error ? error.message : "Failed to verify code",
        });
      } finally {
        setIsAuthenticatorSaving(false);
      }
    },
  );

  const handleDisableAuthenticator = async () => {
    if (
      !(await confirmAction({
        title: "Turn off the authenticator app?",
        description: "Your account will no longer ask for its code when you sign in.",
        confirmLabel: "Turn off",
      }))
    )
      return;
    try {
      setIsDisablingAuthenticator(true);
      await authService.disableAuthenticator();
      setAuthenticatorEnabled(false);
      toast.success("Authenticator app disabled");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to disable 2FA",
      );
    } finally {
      setIsDisablingAuthenticator(false);
    }
  };

  const openPasswordModal = () => {
    passwordForm.reset(emptyPasswordValues);
    passwordForm.clearErrors();
    setShowCurrentPassword(false);
    setShowNewPassword(false);
    setShowConfirmPassword(false);
    setIsPasswordModalOpen(true);
  };

  const closePasswordModal = () => {
    if (isChangingPassword) return;
    setIsPasswordModalOpen(false);
    passwordForm.reset(emptyPasswordValues);
    passwordForm.clearErrors();
    setShowCurrentPassword(false);
    setShowNewPassword(false);
    setShowConfirmPassword(false);
  };

  const handlePasswordSubmit = passwordForm.handleSubmit(async (values) => {
    try {
      setIsChangingPassword(true);
      await authService.changePassword({
        currentPassword: values.currentPassword,
        newPassword: values.newPassword,
      });
      setPasswordLastChangedText("Last changed just now");
      setIsPasswordModalOpen(false);
      passwordForm.reset(emptyPasswordValues);
      toast.success(
        "Password updated. Your other signed-in devices have been signed out.",
      );
      void loadSessions();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to change password";
      const field = resolveStaffAuthErrorField(message);
      passwordForm.setError(
        field === "currentPassword" || field === "newPassword"
          ? field
          : "root",
        { type: "server", message },
      );
    } finally {
      setIsChangingPassword(false);
    }
  });

  const activityData = useMemo<ActivityRow[]>(
    () =>
      profile
        ? buildProfileActivityRows({
            createdAt: profile.createdAt,
            updatedAt: profile.updatedAt,
            passwordChangedAt: profile.passwordChangedAt,
            sessions,
          })
        : [],
    [profile, sessions],
  );

  const sessionData = useMemo<SessionRow[]>(
    () => toProfileSessionRows(sessions),
    [sessions],
  );

  const activityColumns: ColumnDef<ActivityRow>[] = useMemo(
    () => [
      {
        accessorKey: "timestamp",
        header: "Timestamp",
        cell: ({ row }) => (
          <span className="text-sm text-gray-900 dark:text-white">
            {row.original.timestamp}
          </span>
        ),
      },
      {
        accessorKey: "action",
        header: "Action",
        cell: ({ row }) => (
          <span className="text-sm font-medium text-gray-900 dark:text-white">
            {row.original.action}
          </span>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => {
          const status = row.original.status;
          return (
            <Badge
              className={
                status === "success"
                  ? "bg-green-500/10 text-green-600 dark:text-green-400 hover:bg-green-500/20"
                  : status === "failed"
                    ? "bg-red-500/10 text-red-600 dark:text-red-400 hover:bg-red-500/20"
                    : "bg-yellow-500/10 text-yellow-600 dark:text-yellow-400 hover:bg-yellow-500/20"
              }
            >
              {status.charAt(0).toUpperCase() + status.slice(1)}
            </Badge>
          );
        },
      },
      {
        accessorKey: "details",
        header: "Details",
        cell: ({ row }) => (
          <span className="text-sm text-gray-600 dark:text-zinc-400">
            {row.original.details}
          </span>
        ),
      },
      {
        accessorKey: "ipAddress",
        header: "IP Address",
        cell: ({ row }) => (
          <span className="text-sm text-gray-600 dark:text-zinc-400">
            {row.original.ipAddress}
          </span>
        ),
      },
    ],
    [],
  );

  const sessionColumns: ColumnDef<SessionRow>[] = useMemo(
    () => [
      {
        accessorKey: "device",
        header: "Device",
        cell: ({ row }) => (
          <div className="flex items-center gap-2">
            {row.original.current ? (
              <Monitor className="w-4 h-4 text-gray-600 dark:text-zinc-400 flex-shrink-0" />
            ) : (
              <Smartphone className="w-4 h-4 text-gray-600 dark:text-zinc-400 flex-shrink-0" />
            )}
            <div>
              <p className="text-sm text-gray-900 dark:text-white">
                {row.original.device}
              </p>
              <p className="text-xs text-gray-500 dark:text-zinc-500">
                Signed in {row.original.signedInAt}
              </p>
            </div>
          </div>
        ),
      },
      {
        accessorKey: "ipAddress",
        header: "IP Address",
        cell: ({ row }) => (
          <span className="text-sm text-gray-600 dark:text-zinc-400">
            {row.original.ipAddress}
          </span>
        ),
      },
      {
        accessorKey: "lastActive",
        header: "Last Active",
        cell: ({ row }) => (
          <span className="text-sm text-gray-900 dark:text-white whitespace-nowrap">
            {row.original.lastActive}
          </span>
        ),
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) => (
          <Button
            variant="ghost"
            size="sm"
            disabled={row.original.current || revokingSessionId !== null}
            title={
              row.original.current
                ? "This is the device you are using. Sign out to end it."
                : undefined
            }
            onClick={() => void handleRevokeSession(row.original.id)}
            className="text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300"
          >
            {revokingSessionId === row.original.id ? "Revoking..." : "Revoke"}
          </Button>
        ),
      },
    ],
    // handleRevokeSession only closes over state setters and loadSessions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [revokingSessionId],
  );

  if (loading) {
    return (
      <div className="flex items-center justify-center h-[60vh]">
        <Activity className="w-6 h-6 animate-pulse text-[var(--brand-primary)]" />
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="flex items-center justify-center h-[60vh]">
        <p className="text-sm text-gray-500 dark:text-zinc-400">
          Unable to load your profile right now.
        </p>
      </div>
    );
  }

  const name = fullName(profile);
  const role = profile.role?.name || "Clinic Administrator";
  const designation = profile.profile?.jobRole || "-";
  const department = profile.profile?.department || "-";
  const timezone = profile.profile?.timezone || "-";
  const language = profile.profile?.language || "-";
  const dateFormat = profile.profile?.dateFormat || "-";
  const successfulActions = activityData.filter(
    (entry) => entry.status === "success",
  ).length;
  const failedActions = activityData.filter(
    (entry) => entry.status === "failed",
  ).length;
  const activeSessions = sessionData.length;
  const distinctDevices = new Set(sessionData.map((entry) => entry.device))
    .size;

  return (
    <>
      <PageHeader
        title="My Profile"
        breadcrumbs={[{ label: "My Profile" }]}
        actions={[
          {
            label: "Edit Profile",
            icon: Edit,
            onClick: () => navigateTo("/account/edit-profile"),
            variant: "primary",
          },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black">
          <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
            <div className="flex flex-col md:flex-row md:items-center gap-4">
              <div className="relative">
                <Avatar className="w-20 h-20">
                  {profile.profile?.avatar ? (
                    <AvatarImage
                      src={profile.profile.avatar}
                      className="object-cover"
                    />
                  ) : null}
                  <AvatarFallback className="bg-[var(--brand-primary)] text-white text-2xl font-semibold">
                    {avatarText(profile)}
                  </AvatarFallback>
                </Avatar>
                <button
                  type="button"
                  className="absolute bottom-0 right-0 w-7 h-7 rounded-full bg-[var(--brand-primary)] text-white flex items-center justify-center border-2 border-white dark:border-black"
                  onClick={() => navigateTo("/account/edit-profile")}
                >
                  <Camera className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1">
                <div className="flex flex-col md:flex-row md:items-center gap-2 md:gap-3 mb-2">
                  <h2 className="text-xl font-semibold text-gray-900 dark:text-white">
                    {name}
                  </h2>
                  <Badge className="bg-green-500/10 text-green-600 dark:text-green-400 hover:bg-green-500/20 w-fit">
                    <CheckCircle2 className="w-3 h-3 mr-1" />
                    {profile.isActive ? "Active" : "Inactive"}
                  </Badge>
                  <Badge className="bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/20 w-fit">
                    {role}
                  </Badge>
                </div>
                <div className="flex flex-col md:flex-row md:items-center gap-2 md:gap-4 text-sm text-gray-600 dark:text-zinc-400">
                  <span className="flex items-center gap-2">
                    <Mail className="w-4 h-4" />
                    {profile.email}
                  </span>
                  <span className="flex items-center gap-2">
                    <Phone className="w-4 h-4" />
                    {profile.profile?.phoneNumber || "-"}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <Tabs
            value={activeTab}
            onValueChange={setActiveTab}
            className="w-full gap-0"
          >
            <TabsList className="w-full justify-start rounded-none bg-transparent p-0 h-auto border-b border-gray-200 dark:border-zinc-800">
              <TabsTrigger
                value="overview"
                className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-t data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 data-[state=active]:first:border-l-0 px-4 py-2.5 shadow-none data-[state=active]:mb-[-1px] data-[state=active]:pb-[calc(0.625rem+1px)]"
              >
                Overview
              </TabsTrigger>
              <TabsTrigger
                value="security"
                className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-t data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 px-4 py-2.5 shadow-none -ml-[1px] data-[state=active]:mb-[-1px] data-[state=active]:pb-[calc(0.625rem+1px)]"
              >
                Security
              </TabsTrigger>
              <TabsTrigger
                value="sessions"
                className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-t data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 px-4 py-2.5 shadow-none -ml-[1px] data-[state=active]:mb-[-1px] data-[state=active]:pb-[calc(0.625rem+1px)]"
              >
                Sessions
              </TabsTrigger>
              <TabsTrigger
                value="activity"
                className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-t data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 px-4 py-2.5 shadow-none -ml-[1px] data-[state=active]:mb-[-1px] data-[state=active]:pb-[calc(0.625rem+1px)]"
              >
                Activity
              </TabsTrigger>
            </TabsList>

            <TabsContent value="overview" className="mt-0 p-0">
              <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-2">
                      <Briefcase className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        Designation
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-gray-900 dark:text-white">
                      {designation}
                    </p>
                  </div>
                  <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-2">
                      <User className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        Department
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-gray-900 dark:text-white">
                      {department}
                    </p>
                  </div>
                  <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-2">
                      <Calendar className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        Member Since
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-gray-900 dark:text-white">
                      {formatProfileDate(profile.createdAt)}
                    </p>
                  </div>
                  <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-2">
                      <Clock className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        Last Active
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-gray-900 dark:text-white">
                      {profile.updatedAt
                        ? formatProfileDate(profile.updatedAt)
                        : "Active now"}
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                    Personal Information
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Your personal details and contact information.
                  </p>
                </div>
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      First Name
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {profile.profile?.firstName || "-"}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Last Name
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {profile.profile?.lastName || "-"}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Email Address
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {profile.email}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Phone Number
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {profile.profile?.phoneNumber || "-"}
                    </p>
                  </div>
                  <div className="md:col-span-2">
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Bio
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {profile.profile?.bio || "-"}
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                    Role & Access
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Your role and access level in the system.
                  </p>
                </div>
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Role
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {role}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Designation
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {designation}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Department
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {department}
                    </p>
                  </div>
                  <RoleChangeRequestSection />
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
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Timezone
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {timezone}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Language
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {language}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Date Format
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {dateFormat}
                    </p>
                  </div>
                </div>
              </div>

              <UserDisplayPreferenceCard />
            </TabsContent>

            <TabsContent value="security" className="mt-0 p-0">
              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                    Security Settings
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Manage your account security and authentication.
                  </p>
                </div>
                <div className="space-y-3">
                  <div className="flex items-center justify-between p-3 rounded-lg border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-3">
                      <Shield className="w-5 h-5 text-gray-600 dark:text-zinc-400" />
                      <div>
                        <p className="text-sm font-medium text-black dark:text-white">
                          Two-Factor Authentication
                        </p>
                        <p className="text-xs text-gray-600 dark:text-zinc-400">
                          Add an extra layer of security to your account
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={openAuthenticatorModal}
                        disabled={isAuthenticatorInitLoading}
                      >
                        {isAuthenticatorInitLoading
                          ? "Loading..."
                          : authenticatorEnabled
                            ? "Change"
                            : "Set Up"}
                      </Button>
                      {authenticatorEnabled ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={handleDisableAuthenticator}
                          disabled={isDisablingAuthenticator}
                        >
                          {isDisablingAuthenticator
                            ? "Disabling..."
                            : "Disable"}
                        </Button>
                      ) : null}
                      {authenticatorEnabled ? (
                        <CheckCircle2 className="w-5 h-5 text-green-600 dark:text-green-400" />
                      ) : (
                        <AlertCircle className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between p-3 rounded-lg border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-3">
                      <Key className="w-5 h-5 text-gray-600 dark:text-zinc-400" />
                      <div>
                        <p className="text-sm font-medium text-black dark:text-white">
                          Password
                        </p>
                        <p className="text-xs text-gray-600 dark:text-zinc-400">
                          {passwordLastChangedText}
                        </p>
                      </div>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={openPasswordModal}
                    >
                      Change
                    </Button>
                  </div>

                  <div className="flex items-center justify-between p-3 rounded-lg border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-3">
                      <Mail className="w-5 h-5 text-gray-600 dark:text-zinc-400" />
                      <div>
                        <p className="text-sm font-medium text-black dark:text-white">
                          Email Verification
                        </p>
                        <p className="text-xs text-gray-600 dark:text-zinc-400">
                          Codes and password resets go to {profile.email}
                        </p>
                      </div>
                    </div>
                    <CheckCircle2 className="w-5 h-5 text-green-600 dark:text-green-400" />
                  </div>

                  <div className="flex items-center justify-between p-3 rounded-lg border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-3">
                      <Phone className="w-5 h-5 text-gray-600 dark:text-zinc-400" />
                      <div>
                        <p className="text-sm font-medium text-black dark:text-white">
                          Mobile Number
                        </p>
                        <p className="text-xs text-gray-600 dark:text-zinc-400">
                          {profile.profile?.phoneNumber
                            ? "Used for SMS sign-in codes when your clinic sends them"
                            : "No mobile number on your profile"}
                        </p>
                      </div>
                    </div>
                    {profile.profile?.phoneNumber ? (
                      <CheckCircle2 className="w-5 h-5 text-green-600 dark:text-green-400" />
                    ) : (
                      <AlertCircle className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                    )}
                  </div>
                </div>
              </div>

              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                    Recent Security Events
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Track recent security-related activities.
                  </p>
                </div>
                <div className="space-y-3">
                  <div className="p-3 rounded-lg border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-start gap-3">
                      <CheckCircle2 className="w-5 h-5 text-green-600 dark:text-green-400 mt-0.5" />
                      <div>
                        <p className="text-sm font-medium text-black dark:text-white">
                          Password Changed
                        </p>
                        <p className="text-xs text-gray-600 dark:text-zinc-400">
                          {passwordChangedTimestamp(profile)}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="p-3 rounded-lg border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-start gap-3">
                      {authenticatorEnabled ? (
                        <CheckCircle2 className="w-5 h-5 text-green-600 dark:text-green-400 mt-0.5" />
                      ) : (
                        <AlertCircle className="w-5 h-5 text-amber-600 dark:text-amber-400 mt-0.5" />
                      )}
                      <div>
                        <p className="text-sm font-medium text-black dark:text-white">
                          {authenticatorEnabled ? "2FA Enabled" : "2FA Pending"}
                        </p>
                        <p className="text-xs text-gray-600 dark:text-zinc-400">
                          {authenticatorEnabled
                            ? "Authenticator protection is active for your account"
                            : "Set up an authenticator app to protect your account"}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="p-3 rounded-lg border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-start gap-3">
                      <Clock className="w-5 h-5 text-gray-600 dark:text-zinc-400 mt-0.5" />
                      <div>
                        <p className="text-sm font-medium text-black dark:text-white">
                          Last Sign-in
                        </p>
                        <p className="text-xs text-gray-600 dark:text-zinc-400">
                          {profile.lastLoginAt
                            ? formatProfileDateTime(profile.lastLoginAt)
                            : "Not recorded"}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </TabsContent>

            <TabsContent value="sessions" className="mt-0 p-0">
              <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-2">
                      <Activity className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        Active Sessions
                      </span>
                    </div>
                    <p className="text-2xl font-semibold text-gray-900 dark:text-white mb-1">
                      {activeSessions}
                    </p>
                    <p className="text-sm text-gray-600 dark:text-zinc-400">
                      Currently active
                    </p>
                  </div>

                  <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-2">
                      <Monitor className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        Total Devices
                      </span>
                    </div>
                    <p className="text-2xl font-semibold text-gray-900 dark:text-white mb-1">
                      {distinctDevices}
                    </p>
                    <p className="text-sm text-gray-600 dark:text-zinc-400">
                      Signed-in device types
                    </p>
                  </div>

                  <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-2">
                      <Globe className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        Location
                      </span>
                    </div>
                    <p className="text-lg font-semibold text-gray-900 dark:text-white mb-1">
                      {profile.profile?.location || "Primary location"}
                    </p>
                    <p className="text-sm text-gray-600 dark:text-zinc-400">
                      Primary location
                    </p>
                  </div>
                </div>
              </div>

              <div className="px-2 md:px-2 py-4">
                {sessionsError ? (
                  <p
                    role="alert"
                    className="px-2 pb-3 text-sm text-red-600 dark:text-red-400"
                  >
                    {sessionsError}
                  </p>
                ) : null}
                <DataTable
                  columns={sessionColumns}
                  data={sessionData}
                  noBorder
                />
              </div>
            </TabsContent>

            <TabsContent value="activity" className="mt-0 p-0">
              <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-2">
                      <CheckCircle2 className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        Successful Actions
                      </span>
                    </div>
                    <p className="text-2xl font-semibold text-gray-900 dark:text-white mb-1">
                      {successfulActions}
                    </p>
                    <p className="text-sm text-gray-600 dark:text-zinc-400">
                      Recent activity
                    </p>
                  </div>

                  <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-2">
                      <XCircle className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        Failed Actions
                      </span>
                    </div>
                    <p className="text-2xl font-semibold text-gray-900 dark:text-white mb-1">
                      {failedActions}
                    </p>
                    <p className="text-sm text-gray-600 dark:text-zinc-400">
                      Failed sign-ins are recorded in the audit log
                    </p>
                  </div>

                  <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-2">
                      <Clock className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        Last Activity
                      </span>
                    </div>
                    <p className="text-lg font-semibold text-gray-900 dark:text-white mb-1">
                      {profile.lastLoginAt
                        ? formatProfileDate(profile.lastLoginAt)
                        : "Not recorded"}
                    </p>
                    <p className="text-sm text-gray-600 dark:text-zinc-400">
                      Most recent sign-in
                    </p>
                  </div>
                </div>
              </div>

              <div className="px-2 md:px-2 py-4">
                <DataTable
                  columns={activityColumns}
                  data={activityData}
                  noBorder
                />
              </div>
            </TabsContent>
          </Tabs>
        </div>
      </div>

      <AppModal
        open={isAuthenticatorModalOpen}
        onOpenChange={(open) => {
          if (!isAuthenticatorSaving) {
            setIsAuthenticatorModalOpen(open);
          }
        }}
        title={
          authenticatorEnabled
            ? "Change Authenticator App"
            : "Set Up Authenticator App"
        }
        description="Scan the QR in your authenticator app and verify with a 6-digit code."
      >
        <div className="px-6 py-5 space-y-4">
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900 p-4">
            <p className="text-xs font-medium text-gray-700 dark:text-zinc-300 mb-3">
              Scan QR Code
            </p>
            <div className="flex flex-col items-center gap-2">
              {authenticatorQr ? (
                <Image
                  src={authenticatorQr}
                  alt="Authenticator QR"
                  width={220}
                  height={220}
                  className="rounded"
                  unoptimized
                />
              ) : (
                <div className="w-[220px] h-[220px] bg-gray-200 dark:bg-zinc-800 animate-pulse rounded" />
              )}
              <p className="text-xs text-gray-500 dark:text-zinc-400">
                Open Google Authenticator, Microsoft Authenticator, or Authy
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowManualSetup((prev) => !prev)}
            className="text-xs font-medium text-primary hover:underline"
          >
            {showManualSetup
              ? "Hide manual setup details"
              : "Having trouble scanning? Show manual setup"}
          </button>

          {showManualSetup ? (
            <div className="space-y-3 p-3 rounded-lg border border-dashed border-gray-300 dark:border-zinc-700 bg-gray-50/60 dark:bg-zinc-900/40">
              <div>
                <Label className="text-xs text-gray-700 dark:text-zinc-300">
                  Secret Key
                </Label>
                <Input
                  value={authenticatorSecret}
                  readOnly
                  className="font-mono text-xs"
                />
              </div>
              <div>
                <Label className="text-xs text-gray-700 dark:text-zinc-300">
                  OTPAuth URI (Optional)
                </Label>
                <Input
                  value={authenticatorOtpUri}
                  readOnly
                  className="font-mono text-xs"
                />
              </div>
            </div>
          ) : null}

          <form onSubmit={handleAuthenticatorSubmit} className="space-y-3">
            <div>
              <Label
                htmlFor="authenticatorCode"
                className="text-xs font-medium text-gray-700 dark:text-zinc-300"
              >
                6-digit authenticator code
              </Label>
              <Input
                id="authenticatorCode"
                maxLength={6}
                placeholder="Enter code"
                className="mt-1"
                {...authenticatorForm.register("code")}
              />
              {authenticatorForm.formState.errors.code?.message ? (
                <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                  {authenticatorForm.formState.errors.code.message}
                </p>
              ) : null}
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsAuthenticatorModalOpen(false)}
                disabled={isAuthenticatorSaving}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                className="bg-primary hover:bg-primary-hover text-white min-w-[132px]"
                disabled={isAuthenticatorSaving}
              >
                {isAuthenticatorSaving ? "Verifying..." : "Verify and Save"}
              </Button>
            </div>
          </form>
        </div>
      </AppModal>

      <AppModal
        open={isPasswordModalOpen}
        onOpenChange={(open) => {
          if (open) {
            setIsPasswordModalOpen(true);
            return;
          }
          closePasswordModal();
        }}
        title="Change Password"
        description="Enter your current password and set a new one."
      >
        <form onSubmit={handlePasswordSubmit} className="px-6 py-5 space-y-4">
          <div>
            <Label
              htmlFor="currentPassword"
              className="text-xs font-medium text-gray-700 dark:text-zinc-300"
            >
              Current password
            </Label>
            <div className="relative mt-1">
              <Input
                id="currentPassword"
                type={showCurrentPassword ? "text" : "password"}
                placeholder="Enter current password"
                {...passwordForm.register("currentPassword")}
              />
              <button
                type="button"
                onClick={() => setShowCurrentPassword((prev) => !prev)}
                className="absolute inset-y-0 right-0 px-3 text-gray-500"
                aria-label="Toggle current password visibility"
              >
                {showCurrentPassword ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
            {passwordForm.formState.errors.currentPassword?.message ? (
              <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                {passwordForm.formState.errors.currentPassword.message}
              </p>
            ) : null}
          </div>

          <div>
            <Label
              htmlFor="newPassword"
              className="text-xs font-medium text-gray-700 dark:text-zinc-300"
            >
              New password
            </Label>
            <div className="relative mt-1">
              <Input
                id="newPassword"
                type={showNewPassword ? "text" : "password"}
                placeholder="Enter new password"
                autoComplete="new-password"
                maxLength={128}
                {...passwordForm.register("newPassword")}
              />
              <button
                type="button"
                onClick={() => setShowNewPassword((prev) => !prev)}
                className="absolute inset-y-0 right-0 px-3 text-gray-500"
                aria-label="Toggle new password visibility"
              >
                {showNewPassword ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
            {passwordForm.formState.errors.newPassword?.message ? (
              <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                {passwordForm.formState.errors.newPassword.message}
              </p>
            ) : passwordPolicy ? (
              <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">
                {describePasswordPolicy(passwordPolicy)}
              </p>
            ) : null}
          </div>

          <div>
            <Label
              htmlFor="confirmPassword"
              className="text-xs font-medium text-gray-700 dark:text-zinc-300"
            >
              Confirm new password
            </Label>
            <div className="relative mt-1">
              <Input
                id="confirmPassword"
                type={showConfirmPassword ? "text" : "password"}
                placeholder="Re-enter new password"
                {...passwordForm.register("confirmPassword")}
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword((prev) => !prev)}
                className="absolute inset-y-0 right-0 px-3 text-gray-500"
                aria-label="Toggle confirm password visibility"
              >
                {showConfirmPassword ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
            {passwordForm.formState.errors.confirmPassword?.message ? (
              <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                {passwordForm.formState.errors.confirmPassword.message}
              </p>
            ) : null}
          </div>

          {passwordForm.formState.errors.root?.message ? (
            <p className="text-xs text-red-600 dark:text-red-400">
              {passwordForm.formState.errors.root.message}
            </p>
          ) : null}

          <div className="flex items-center justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              onClick={closePasswordModal}
              disabled={isChangingPassword}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              className="bg-primary hover:bg-primary-hover text-white min-w-[132px]"
              disabled={isChangingPassword}
            >
              {isChangingPassword ? "Saving..." : "Save Password"}
            </Button>
          </div>
        </form>
      </AppModal>
    </>
  );
}
