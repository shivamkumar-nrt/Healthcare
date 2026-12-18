"use client";

import { useRouter } from "next/navigation";
import { useDashboard } from "@/contexts/DashboardContext";
import {
  Edit,
  Mail,
  MapPin,
  Briefcase,
  Calendar,
  Clock,
  Shield,
  Key,
  Activity,
  Monitor,
  Smartphone,
  Globe,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Camera,
  Eye,
  EyeOff,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { PageHeader } from "@/components/admin/layout/PageHeader";
import { useState, useMemo, useEffect } from "react";
import { DataTable } from "@/components/admin/ui/DataTable";
import { ColumnDef } from "@tanstack/react-table";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import QRCode from "qrcode";
import { AppModal } from "@/components/admin/ui/AppModal";
import {
  authService,
  type AuthSession,
  type AuthUserProfile,
} from "@/services/auth.service";
import { formatPhoneForDisplay } from "@/lib/phone-format";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { usePasswordPolicy } from "@/hooks/use-password-policy";
import { describePasswordPolicy } from "@/lib/password-policy";
import {
  MAX_PASSWORD_LENGTH,
  resolveStaffAuthErrorField,
} from "@/lib/staff-auth-forms";
import {
  buildProfileActivityRows,
  buildTenantPasswordSchema,
  formatProfileDate,
  formatProfileDateTime,
  tenantAuthenticatorSchema,
  toProfileSessionRows,
  type ProfileActivityRow,
  type ProfileSessionRow,
  type TenantAuthenticatorFormValues,
  type TenantPasswordFormValues,
} from "@/components/tenant/features/account/tenantProfile.helpers";
import { confirmAction } from "@/components/ui/confirm-dialog";

const emptyPasswordValues: TenantPasswordFormValues = {
  currentPassword: "",
  newPassword: "",
  confirmPassword: "",
};

export function ProfilePage() {
  const router = useRouter();
  const { isHeaderPinned, setIsHeaderPinned } = useDashboard();

  const [activeTab, setActiveTab] = useState("overview");

  const { user: authUser } = useAuth();
  const [is2FAEnabled, setIs2FAEnabled] = useState(false);
  const [is2FALoading, setIs2FALoading] = useState(true);
  const [isDisabling2FA, setIsDisabling2FA] = useState(false);
  const [is2FAModalOpen, setIs2FAModalOpen] = useState(false);
  const [is2FASaving, setIs2FASaving] = useState(false);
  const [is2FAInitLoading, setIs2FAInitLoading] = useState(false);
  const [is2FAStatusError, setIs2FAStatusError] = useState(false);
  const [twoFaSecret, setTwoFaSecret] = useState("");
  const [twoFaOtpUri, setTwoFaOtpUri] = useState("");
  const [twoFaQr, setTwoFaQr] = useState("");
  const [showManualSetup, setShowManualSetup] = useState(false);
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [account, setAccount] = useState<AuthUserProfile | null>(null);
  const [passwordJustChanged, setPasswordJustChanged] = useState(false);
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
  const twoFaForm = useForm<TenantAuthenticatorFormValues>({
    resolver: zodResolver(tenantAuthenticatorSchema),
    defaultValues: { code: "" },
  });

  const loadSessions = async () => {
    try {
      const result = await authService.listMySessions(1, 50);
      setSessions(result.data);
      setSessionsError(null);
    } catch (error) {
      setSessionsError(
        error instanceof Error ? error.message : "Failed to load sessions",
      );
    }
  };

  useEffect(() => {
    const load2faStatus = async () => {
      try {
        setIs2FALoading(true);
        const data = await authService.getAuthenticatorStatus();
        setIs2FAEnabled(!!data.enabled);
        setIs2FAStatusError(false);
      } catch {
        // Unknown is not "off": say it could not be read.
        setIs2FAStatusError(true);
      } finally {
        setIs2FALoading(false);
      }
    };

    void load2faStatus();
    void authService
      .getProfile()
      .then(setAccount)
      .catch(() => setAccount(null));
    void loadSessions();
  }, []);

  const passwordLastChangedText = passwordJustChanged
    ? "Last changed just now"
    : account?.passwordChangedAt
      ? `Last changed ${formatProfileDate(account.passwordChangedAt)}`
      : "Last change not recorded";

  const profile =
    authUser?.profile && typeof authUser.profile === "object"
      ? (authUser.profile as Record<string, unknown>)
      : {};

  const profileValue = (key: string) => {
    const value = profile[key];
    return typeof value === "string" ? value : "";
  };

  const roleValue = profileValue("jobRole") || authUser?.role;
  const normalizedRole =
    typeof roleValue === "string"
      ? roleValue
      : roleValue && typeof roleValue === "object"
        ? String(
            (roleValue as { name?: unknown }).name ??
              (roleValue as { slug?: unknown }).slug ??
              (roleValue as { id?: unknown }).id ??
              "Administrator",
          )
        : "Administrator";

  const user = {
    id: authUser?.id || "",
    name: authUser?.profile
      ? `${profileValue("firstName")} ${profileValue("lastName")}`
      : "-",
    email: authUser?.email || "-",
    phone: formatPhoneForDisplay(profileValue("phoneNumber")) || "-",
    role: normalizedRole,
    department: profileValue("department") || "N/A",
    location: profileValue("location") || "N/A",
    timezone: profileValue("timezone") || "-",
    joinDate: account?.createdAt ? formatProfileDate(account.createdAt) : "-",
    lastActive: account?.lastLoginAt
      ? formatProfileDateTime(account.lastLoginAt)
      : "-",
    status: "active",
    avatar: profileValue("avatar"),
    initials: authUser?.profile
      ? `${profileValue("firstName").charAt(0) || ""}${profileValue("lastName").charAt(0) || ""}`.toUpperCase() ||
        "AD"
      : "AD",
  };

  const handleDisable2FA = async () => {
    if (
      !(await confirmAction({
        title: "Turn off the authenticator app?",
        description: "Your account will no longer ask for its code when you sign in.",
        confirmLabel: "Turn off",
      }))
    )
      return;
    try {
      setIsDisabling2FA(true);
      await authService.disableAuthenticator();
      setIs2FAEnabled(false);
      toast.success("Authenticator app disabled");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to disable 2FA",
      );
    } finally {
      setIsDisabling2FA(false);
    }
  };

  const open2FASetupModal = async () => {
    try {
      setIs2FAInitLoading(true);
      twoFaForm.reset({ code: "" });
      setShowManualSetup(false);
      const data = await authService.startAuthenticatorChange();
      setTwoFaSecret(data.secret);
      setTwoFaOtpUri(data.otpauthUri);
      const qr = await QRCode.toDataURL(data.otpauthUri, {
        width: 220,
        margin: 1,
      });
      setTwoFaQr(qr);
      setIs2FAModalOpen(true);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to initialize authenticator setup",
      );
    } finally {
      setIs2FAInitLoading(false);
    }
  };

  const handleVerify2FASetup = twoFaForm.handleSubmit(async ({ code }) => {
    try {
      setIs2FASaving(true);
      await authService.verifyAuthenticatorChange({ code });
      setIs2FAEnabled(true);
      setIs2FAStatusError(false);
      setIs2FAModalOpen(false);
      toast.success("Authenticator app updated successfully");
    } catch (error) {
      twoFaForm.setError("code", {
        type: "server",
        message:
          error instanceof Error ? error.message : "Failed to verify code",
      });
    } finally {
      setIs2FASaving(false);
    }
  });

  const resetPasswordModalState = () => {
    passwordForm.reset(emptyPasswordValues);
    passwordForm.clearErrors();
    setShowCurrentPassword(false);
    setShowNewPassword(false);
    setShowConfirmPassword(false);
  };

  const openPasswordModal = () => {
    resetPasswordModalState();
    setIsPasswordModalOpen(true);
  };

  const closePasswordModal = () => {
    if (isChangingPassword) return;
    setIsPasswordModalOpen(false);
    resetPasswordModalState();
  };

  const handleChangePassword = passwordForm.handleSubmit(async (values) => {
    try {
      setIsChangingPassword(true);
      await authService.changePassword({
        currentPassword: values.currentPassword,
        newPassword: values.newPassword,
      });
      setPasswordJustChanged(true);
      toast.success(
        "Password updated. Your other signed-in devices have been signed out.",
      );
      setIsPasswordModalOpen(false);
      resetPasswordModalState();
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

  // Real account events and live sessions only (see tenantProfile.helpers).
  type ActivityLog = ProfileActivityRow;
  type ActiveSession = ProfileSessionRow;

  const activityLogData: ActivityLog[] = useMemo(
    () =>
      buildProfileActivityRows({
        createdAt: account?.createdAt,
        updatedAt: account?.updatedAt,
        passwordChangedAt: account?.passwordChangedAt,
        sessions,
      }),
    [account, sessions],
  );

  const activeSessionsData: ActiveSession[] = useMemo(
    () => toProfileSessionRows(sessions),
    [sessions],
  );

  // Activity Log Columns
  const activityColumns: ColumnDef<ActivityLog>[] = useMemo(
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
          <span className="text-sm text-gray-600 dark:text-zinc-400 font-mono">
            {row.original.ipAddress}
          </span>
        ),
      },
    ],
    [],
  );

  // Active Sessions Columns
  const sessionsColumns: ColumnDef<ActiveSession>[] = useMemo(
    () => [
      {
        accessorKey: "device",
        header: "Device",
        cell: ({ row }) => (
          <div className="flex items-center gap-2">
            {row.original.current ? (
              <Monitor className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
            ) : (
              <Smartphone className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
            )}
            <span className="text-sm font-medium text-gray-900 dark:text-white">
              {row.original.device}
            </span>
          </div>
        ),
      },
      {
        accessorKey: "signedInAt",
        header: "Signed In",
        cell: ({ row }) => (
          <span className="text-sm text-gray-900 dark:text-white">
            {row.original.signedInAt}
          </span>
        ),
      },
      {
        accessorKey: "ipAddress",
        header: "IP Address",
        cell: ({ row }) => (
          <span className="text-sm text-gray-600 dark:text-zinc-400 font-mono">
            {row.original.ipAddress}
          </span>
        ),
      },
      {
        accessorKey: "lastActive",
        header: "Last Active",
        cell: ({ row }) => (
          <span className="text-sm text-gray-900 dark:text-white">
            {row.original.lastActive}
          </span>
        ),
      },
      {
        id: "actions",
        header: "Actions",
        cell: ({ row }) => (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void handleRevokeSession(row.original.id)}
            disabled={row.original.current || revokingSessionId !== null}
            title={
              row.original.current
                ? "This is the device you are using. Sign out to end it."
                : undefined
            }
            className="text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300"
          >
            {revokingSessionId === row.original.id ? "Revoking..." : "Revoke"}
          </Button>
        ),
      },
    ],
    // handleRevokeSession only closes over setters and loadSessions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [revokingSessionId],
  );

  return (
    <>
      {/* Header */}
      <PageHeader
        title="My Profile"
        breadcrumbs={[
          {
            label: "Account",
            onClick: () => console.log("Navigate to Account"),
          },
          { label: "Profile" },
        ]}
        actions={[
          {
            label: "Edit Profile",
            icon: Edit,
            onClick: () => router.push("/account/edit-profile"),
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
          {/* Profile Header */}
          <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
            <div className="flex flex-col md:flex-row md:items-center gap-4">
              <div className="relative">
                <Avatar className="w-20 h-20">
                  {user.avatar ? (
                    <AvatarImage src={user.avatar} className="object-cover" />
                  ) : null}
                  <AvatarFallback className="bg-[var(--brand-primary)] text-white text-2xl font-semibold">
                    {user.initials}
                  </AvatarFallback>
                </Avatar>
                <button
                  className="absolute bottom-0 right-0 w-7 h-7 rounded-full bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white flex items-center justify-center border-2 border-white dark:border-black transition-colors"
                  onClick={() => router.push("/account/edit-profile")}
                >
                  <Camera className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1">
                <div className="flex flex-col md:flex-row md:items-center gap-2 md:gap-3 mb-2">
                  <h2 className="text-xl font-semibold text-gray-900 dark:text-white">
                    {user.name}
                  </h2>
                  <Badge className="bg-green-500/10 text-green-600 dark:text-green-400 hover:bg-green-500/20 w-fit">
                    <CheckCircle2 className="w-3 h-3 mr-1" />
                    Active
                  </Badge>
                </div>
                <div className="flex flex-col md:flex-row md:items-center gap-2 md:gap-4 text-sm text-gray-600 dark:text-zinc-400">
                  <span className="flex items-center gap-2">
                    <Mail className="w-4 h-4" />
                    {user.email}
                  </span>
                  <span className="flex items-center gap-2">
                    <Briefcase className="w-4 h-4" />
                    {user.role}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Tabs Section */}
          <Tabs
            value={activeTab}
            onValueChange={setActiveTab}
            className="w-full"
          >
            <TabsList className="w-full justify-start rounded-none bg-transparent p-0 h-auto">
              <TabsTrigger
                value="overview"
                className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 data-[state=active]:first:border-l-0 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none"
              >
                Overview
              </TabsTrigger>
              <TabsTrigger
                value="security"
                className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none -ml-px"
              >
                Security
              </TabsTrigger>
              <TabsTrigger
                value="sessions"
                className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none -ml-px"
              >
                Sessions
              </TabsTrigger>
              <TabsTrigger
                value="activity"
                className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 data-[state=active]:last:border-r-0 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none -ml-px"
              >
                Activity
              </TabsTrigger>
            </TabsList>

            {/* Overview Tab */}
            <TabsContent value="overview" className="mt-0 p-0">
              {/* Stats Section */}
              <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-2">
                      <Briefcase className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        Role
                      </span>
                    </div>
                    <p className="text-lg font-semibold text-gray-900 dark:text-white">
                      {user.role}
                    </p>
                  </div>
                  <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-2">
                      <MapPin className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        Department
                      </span>
                    </div>
                    <p className="text-lg font-semibold text-gray-900 dark:text-white">
                      {user.department}
                    </p>
                  </div>
                  <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-2">
                      <Calendar className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        Joined
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-gray-900 dark:text-white">
                      {user.joinDate}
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
                      {user.lastActive}
                    </p>
                  </div>
                </div>
              </div>

              {/* Personal Information Section */}
              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                    Personal Information
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Your basic profile and contact information.
                  </p>
                </div>
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Full Name
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {user.name}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Email Address
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {user.email}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Phone Number
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {user.phone}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Location
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {user.location}
                    </p>
                  </div>
                </div>
              </div>

              {/* Work Information Section */}
              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                    Work Information
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Your role and department details.
                  </p>
                </div>
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Role
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {user.role}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Department
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {user.department}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Join Date
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {user.joinDate}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Employee ID
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      EMP-{user.id.toString().padStart(5, "0")}
                    </p>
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
                    Your timezone and language settings.
                  </p>
                </div>
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Timezone
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {user.timezone}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Language
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      English (US)
                    </p>
                  </div>
                </div>
              </div>
            </TabsContent>

            {/* Security Tab */}
            <TabsContent value="security" className="mt-0 p-0">
              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                    Security Features
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Manage your account security settings.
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
                          {is2FAStatusError
                            ? "Could not load the authenticator status. Refresh to try again."
                            : is2FAEnabled
                              ? "Authenticator app is configured for your account"
                              : "Authenticator app is not configured"}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {!is2FALoading && (
                        <>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={open2FASetupModal}
                            disabled={is2FAInitLoading}
                          >
                            {is2FAInitLoading
                              ? "Loading..."
                              : is2FAEnabled
                                ? "Change"
                                : "Set up"}
                          </Button>
                          {is2FAEnabled && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={handleDisable2FA}
                              disabled={isDisabling2FA}
                              className="text-red-600 hover:text-red-700"
                            >
                              {isDisabling2FA ? "Disabling..." : "Disable"}
                            </Button>
                          )}
                        </>
                      )}
                      {is2FAEnabled ? (
                        <CheckCircle2 className="w-5 h-5 text-green-600 dark:text-green-400" />
                      ) : (
                        <XCircle className="w-5 h-5 text-gray-400 dark:text-zinc-600" />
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
                    <Button variant="outline" size="sm" onClick={openPasswordModal}>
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
                          Codes and password resets go to {user.email}
                        </p>
                      </div>
                    </div>
                    <CheckCircle2 className="w-5 h-5 text-green-600 dark:text-green-400" />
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
                          Feb 1, 2026 at 3:20 PM
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="p-3 rounded-lg border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-start gap-3">
                      <CheckCircle2 className="w-5 h-5 text-green-600 dark:text-green-400 mt-0.5" />
                      <div>
                        <p className="text-sm font-medium text-black dark:text-white">
                          2FA Enabled
                        </p>
                        <p className="text-xs text-gray-600 dark:text-zinc-400">
                          Jan 20, 2026 at 10:15 AM
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="p-3 rounded-lg border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-start gap-3">
                      <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-400 mt-0.5" />
                      <div>
                        <p className="text-sm font-medium text-black dark:text-white">
                          Failed Login Attempt
                        </p>
                        <p className="text-xs text-gray-600 dark:text-zinc-400">
                          Jan 15, 2026 at 11:45 PM from unknown IP
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </TabsContent>

            {/* Sessions Tab */}
            <TabsContent value="sessions" className="mt-0 p-0">
              {/* Summary Cards */}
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
                      {activeSessionsData.length}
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
                      {new Set(activeSessionsData.map((s) => s.device)).size}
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
                      {user.location}
                    </p>
                    <p className="text-sm text-gray-600 dark:text-zinc-400">
                      Location on your profile
                    </p>
                  </div>
                </div>
              </div>

              {/* Sessions Table */}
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
                  columns={sessionsColumns}
                  data={activeSessionsData}
                />
              </div>
            </TabsContent>

            {/* Activity Tab */}
            <TabsContent value="activity" className="mt-0 p-0">
              {/* Activity Summary */}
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
                      {
                        activityLogData.filter((a) => a.status === "success")
                          .length
                      }
                    </p>
                    <p className="text-sm text-gray-600 dark:text-zinc-400">
                      Events shown below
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
                      {
                        activityLogData.filter((a) => a.status === "failed")
                          .length
                      }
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
                      {user.lastActive}
                    </p>
                    <p className="text-sm text-gray-600 dark:text-zinc-400">
                      Most recent sign-in
                    </p>
                  </div>
                </div>
              </div>

              {/* Activity Log Table */}
              <div className="px-2 md:px-2 py-4">
                <DataTable columns={activityColumns} data={activityLogData} />
              </div>
            </TabsContent>
          </Tabs>
        </div>
      </div>

      <AppModal
        open={is2FAModalOpen}
        onOpenChange={setIs2FAModalOpen}
        title={is2FAEnabled ? "Change Authenticator App" : "Set Up Authenticator App"}
        description="Scan the QR in your authenticator app and verify with a 6-digit code."
      >
        <div className="px-6 py-5 space-y-4">
            <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900 p-4">
              <p className="text-xs font-medium text-gray-700 dark:text-zinc-300 mb-3">
                Scan QR Code
              </p>
              <div className="flex flex-col items-center gap-2">
              {twoFaQr ? (
                <img
                  src={twoFaQr}
                  alt="Authenticator QR"
                  className="w-[220px] h-[220px] rounded"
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

            {showManualSetup && (
              <div className="space-y-3 p-3 rounded-lg border border-dashed border-gray-300 dark:border-zinc-700 bg-gray-50/60 dark:bg-zinc-900/40">
                <div>
                  <Label className="text-xs text-gray-700 dark:text-zinc-300">
                    Secret Key
                  </Label>
                  <Input value={twoFaSecret} readOnly className="font-mono text-xs" />
                </div>
                <div>
                  <Label className="text-xs text-gray-700 dark:text-zinc-300">
                    OTPAuth URI (Optional)
                  </Label>
                  <Input value={twoFaOtpUri} readOnly className="font-mono text-xs" />
                </div>
              </div>
            )}

            <form onSubmit={handleVerify2FASetup} className="space-y-3">
              <div>
                <Label
                  htmlFor="twoFaCode"
                  className="text-xs font-medium text-gray-700 dark:text-zinc-300"
                >
                  6-digit authenticator code
                </Label>
                <Input
                  id="twoFaCode"
                  {...twoFaForm.register("code")}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  placeholder="Enter code"
                  className="mt-1"
                  aria-invalid={Boolean(twoFaForm.formState.errors.code)}
                />
                {twoFaForm.formState.errors.code?.message ? (
                  <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                    {twoFaForm.formState.errors.code.message}
                  </p>
                ) : null}
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIs2FAModalOpen(false)}
                  disabled={is2FASaving}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  className="bg-primary hover:bg-primary-hover text-white min-w-[132px]"
                  disabled={is2FASaving}
                >
                  {is2FASaving ? "Verifying..." : "Verify and Save"}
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
        <form onSubmit={handleChangePassword} className="px-6 py-5 space-y-4">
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
                  autoComplete="current-password"
                  maxLength={MAX_PASSWORD_LENGTH}
                  {...passwordForm.register("currentPassword")}
                  placeholder="Enter current password"
                  aria-invalid={Boolean(
                    passwordForm.formState.errors.currentPassword,
                  )}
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
                  autoComplete="new-password"
                  maxLength={MAX_PASSWORD_LENGTH}
                  {...passwordForm.register("newPassword")}
                  placeholder="Enter new password"
                  aria-invalid={Boolean(
                    passwordForm.formState.errors.newPassword,
                  )}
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
                  autoComplete="new-password"
                  maxLength={MAX_PASSWORD_LENGTH}
                  {...passwordForm.register("confirmPassword")}
                  placeholder="Re-enter new password"
                  aria-invalid={Boolean(
                    passwordForm.formState.errors.confirmPassword,
                  )}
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
            </div>

            {passwordForm.formState.errors.confirmPassword?.message ? (
              <p className="text-xs text-red-600 dark:text-red-400">
                {passwordForm.formState.errors.confirmPassword.message}
              </p>
            ) : null}
            {passwordForm.formState.errors.root?.message ? (
              <p role="alert" className="text-xs text-red-600 dark:text-red-400">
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
