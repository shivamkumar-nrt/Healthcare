"use client";

import { useEffect, useRef } from "react";
import { Shield, Check, X, Info } from "lucide-react";
import { MODAL_HEADER_BAND_CLASS, MODAL_HEADER_CLOSE_CLASS } from "@/components/ui/dialog";
import {
  useRole,
  ADMIN_ROLES,
  TENANT_ROLES,
  type RoleDefinition,
} from "../contexts/RoleContext";

interface RoleSwitcherModalProps {
  isOpen: boolean;
  onClose: () => void;
  scope: "admin" | "tenant";
}

export function RoleSwitcherModal({ isOpen, onClose, scope }: RoleSwitcherModalProps) {
  const {
    activeAdminRole,
    activeTenantRole,
    setActiveAdminRole,
    setActiveTenantRole,
  } = useRole();

  const modalRef = useRef<HTMLDivElement>(null);

  const activeRole = scope === "admin" ? activeAdminRole : activeTenantRole;
  const roles = scope === "admin" ? ADMIN_ROLES : TENANT_ROLES;

  const handleSelect = (role: RoleDefinition) => {
    if (scope === "admin") {
      setActiveAdminRole(role);
    } else {
      setActiveTenantRole(role);
    }
    onClose();
  };

  // Close on Escape
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  // Close on click outside
  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (modalRef.current && !modalRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    // Delay to prevent immediate close from the trigger click
    const timer = setTimeout(() => {
      document.addEventListener("mousedown", handleClickOutside);
    }, 10);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div
        ref={modalRef}
        className="w-full max-w-md mx-4 bg-white dark:bg-zinc-900 border border-gray-300 dark:border-zinc-700 rounded-lg shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className={`m-5 mb-0 ${MODAL_HEADER_BAND_CLASS}`}>
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-md flex items-center justify-center bg-white/20 text-white ring-1 ring-white/30">
              <Shield className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-lg leading-tight font-semibold tracking-tight">
                Switch Role
              </h3>
              <p className="text-xs text-white/85">
                {scope === "admin" ? "Admin Panel" : "Tenant Dashboard"} RBAC Preview
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className={MODAL_HEADER_CLOSE_CLASS}
          >
            <X />
          </button>
        </div>

        {/* Info Banner */}
        <div className="mx-5 mt-4 mb-3 px-3 py-2 rounded-md bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/50 flex items-start gap-2">
          <Info className="w-3.5 h-3.5 mt-0.5 text-blue-500 flex-shrink-0" />
          <p className="text-xs text-blue-700 dark:text-blue-300">
            This is a UI preview only. Sidebar modules will show/hide based on the selected role. No actual permissions are enforced.
          </p>
        </div>

        {/* Role List */}
        <div className="px-3 pb-4 space-y-1 max-h-[50vh] overflow-y-auto">
          {roles.map((role) => {
            const isActive = activeRole.id === role.id;
            return (
              <button
                key={role.id}
                onClick={() => handleSelect(role)}
                className="w-full flex items-center gap-3 px-3 py-3 rounded-md transition-colors hover:bg-gray-100 dark:hover:bg-zinc-800 text-left"
                style={
                  isActive
                    ? {
                        backgroundColor: `color-mix(in srgb, ${role.color} 8%, transparent)`,
                        outline: `1.5px solid ${role.color}`,
                      }
                    : undefined
                }
              >
                {/* Avatar */}
                <div
                  className="w-9 h-9 rounded-full flex items-center justify-center text-white text-xs flex-shrink-0"
                  style={{ backgroundColor: role.color, fontWeight: 600 }}
                >
                  {role.avatar}
                </div>

                {/* Info */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className="text-sm text-gray-900 dark:text-white"
                      style={{ fontWeight: isActive ? 600 : 500 }}
                    >
                      {role.label}
                    </span>
                    {isActive && (
                      <span
                        className="text-[0.625rem] px-1.5 py-0.5 rounded-full text-white"
                        style={{ backgroundColor: role.color, fontWeight: 600 }}
                      >
                        Active
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mt-0.5 truncate">
                    {role.description}
                  </p>
                  {/* Module tags */}
                  <div className="flex flex-wrap gap-1 mt-1.5">
                    {role.allowedModules.includes("*") ? (
                      <span className="text-[0.625rem] px-1.5 py-0.5 rounded bg-gray-200 dark:bg-zinc-700 text-gray-600 dark:text-zinc-300">
                        All Modules
                      </span>
                    ) : (
                      role.allowedModules.map((m) => (
                        <span
                          key={m}
                          className="text-[0.625rem] px-1.5 py-0.5 rounded bg-gray-100 dark:bg-zinc-800 text-gray-500 dark:text-zinc-400 capitalize"
                        >
                          {m.replace(/-/g, " ")}
                        </span>
                      ))
                    )}
                  </div>
                </div>

                {/* Check */}
                {isActive && (
                  <Check className="w-4 h-4 flex-shrink-0" style={{ color: role.color }} />
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}




