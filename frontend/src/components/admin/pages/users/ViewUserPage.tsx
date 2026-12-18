"use client";

import { useDashboard } from "@/contexts/DashboardContext";
import { Edit, ArrowLeft, CheckCircle, Ban } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/admin/layout/PageHeader";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { UserItem, usersService } from "@/services/users.service";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";

const toInitials = (fullName: string) =>
  fullName
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");

const formatDate = (value: string) => {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "-";
  return parsed.toLocaleDateString("en-US", {
    month: "short",
    day: "2-digit",
    year: "numeric",
  });
};

export function ViewUserPage() {
  const router = useRouter();
  const params = useParams<{ id?: string }>();
  const id = params?.id;
  const { isHeaderPinned, setIsHeaderPinned } = useDashboard();
  const { can } = useAuth();
  const canUserUpdate = can("user", ["update", "edit"]);
  const [user, setUser] = useState<UserItem | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      if (!id) return;
      try {
        setLoading(true);
        const data = await usersService.getUserById(id);
        setUser(data);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Failed to load user");
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, [id]);

  const avatar = useMemo(() => toInitials(user?.fullName || ""), [user?.fullName]);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <p className="text-sm text-gray-600 dark:text-zinc-400">Loading user...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="text-center">
          <h2 className="text-xl font-semibold text-gray-900 dark:text-white mb-2">
            User Not Found
          </h2>
          <p className="text-sm text-gray-600 dark:text-zinc-400 mb-4">
            The user you are looking for does not exist.
          </p>
          <Button onClick={() => router.push("/users")}>
            <ArrowLeft className="w-4 h-4 mr-2" />
            Back to Users
          </Button>
        </div>
      </div>
    );
  }

  return (
    <>
      <PageHeader
        title="User Details"
        breadcrumbs={[
          {
            label: "Accounts",
            onClick: () => console.log("Navigate to Accounts"),
          },
          {
            label: "Users",
            onClick: () => router.push("/users"),
          },
          { label: user.fullName },
        ]}
        actions={[
          ...(canUserUpdate
            ? [
                {
                  label: "Edit User",
                  icon: Edit,
                  onClick: () => router.push(`/users/${user.id}/edit`),
                  variant: "primary" as const,
                },
              ]
            : []),
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onPinToggle={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="px-4 py-4">
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black">
          <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
            <div className="flex flex-col md:flex-row md:items-center gap-4">
              <Avatar className="w-20 h-20">
                <AvatarFallback
                  className="text-white text-2xl"
                  style={{ backgroundColor: "var(--brand-primary)" }}
                >
                  {avatar}
                </AvatarFallback>
              </Avatar>
              <div className="flex-1">
                <div className="flex flex-col md:flex-row md:items-center gap-2 md:gap-3 mb-2">
                  <h2 className="text-xl font-semibold text-gray-900 dark:text-white">
                    {user.fullName}
                  </h2>
                  <Badge
                    variant={user.isActive ? "default" : "secondary"}
                    className={
                      user.isActive
                        ? "bg-green-100 dark:bg-green-900/20 text-green-800 dark:text-green-400 w-fit"
                        : "bg-gray-100 dark:bg-zinc-800 text-gray-800 dark:text-zinc-400 w-fit"
                    }
                  >
                    {user.isActive ? (
                      <CheckCircle className="w-3 h-3 mr-1" />
                    ) : (
                      <Ban className="w-3 h-3 mr-1" />
                    )}
                    {user.isActive ? "Active" : "Inactive"}
                  </Badge>
                </div>
                <p className="text-sm text-gray-600 dark:text-zinc-400">{user.email}</p>
              </div>
            </div>
          </div>

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                Basic Information
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Personal details and contact information.
              </p>
            </div>
            <div className="space-y-4">
              <div>
                <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Full Name</p>
                <p className="text-sm font-medium text-black dark:text-white">{user.fullName}</p>
              </div>
              <div>
                <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Email Address</p>
                <p className="text-sm font-medium text-black dark:text-white">{user.email}</p>
              </div>
              <div>
                <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Phone Number</p>
                <p className="text-sm font-medium text-black dark:text-white">
                  {user.phoneNumber || "Not provided"}
                </p>
              </div>
              <div>
                <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Bio</p>
                <p className="text-sm font-medium text-black dark:text-white">
                  {user.bio || "No bio available"}
                </p>
              </div>
            </div>
          </div>

          <div className="border-t border-gray-200 dark:border-zinc-800"></div>

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                Account Information
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Account status and activity details.
              </p>
            </div>
            <div className="space-y-4">
              <div>
                <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Account Status</p>
                <p className="text-sm font-medium text-black dark:text-white">
                  {user.isActive ? "Active" : "Inactive"}
                </p>
              </div>
              <div>
                <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Joined Date</p>
                <p className="text-sm font-medium text-black dark:text-white">
                  {formatDate(user.createdAt)}
                </p>
              </div>
              <div>
                <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Last Updated</p>
                <p className="text-sm font-medium text-black dark:text-white">
                  {formatDate(user.updatedAt)}
                </p>
              </div>
            </div>
          </div>

          <div className="border-t border-gray-200 dark:border-zinc-800"></div>

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                Role & Permissions
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                User assigned role and access level.
              </p>
            </div>
            <div className="space-y-4">
              <div>
                <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Assigned Role</p>
                <div className="inline-flex items-center gap-2 px-3 py-2 bg-gray-50 dark:bg-zinc-900 rounded-md border border-gray-200 dark:border-zinc-800">
                  <p className="text-sm font-medium text-black dark:text-white">
                    {user.roleName || "Unassigned"}
                  </p>
                </div>
              </div>
              <div className="p-3 bg-gray-50 dark:bg-zinc-900 rounded-md border border-gray-200 dark:border-zinc-800">
                <p className="text-xs text-gray-600 dark:text-zinc-400">
                  {user.roleName
                    ? `${user.roleName} role controls this user access level.`
                    : "No role is assigned to this user."}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
