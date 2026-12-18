"use client";

import { useMemo, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, Check, Search, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  SHEET_BRAND_HEADER_TILE_CLASS,
  SIDE_PANEL_BRAND_HEADER_CLASS,
  SIDE_PANEL_BRAND_TITLE_CLASS,
} from "@/components/ui/sheet-styles";
import {
  createTenantLiveChatGroup,
  updateTenantLiveChatGroup,
  type LiveChatConversationDetail,
  type LiveChatStartTarget,
} from "@/services/live-chat.service";
import {
  liveChatGroupErrorField,
  liveChatGroupSchema,
  type LiveChatGroupFormValues,
} from "./live-chat-group.validation";

interface Props {
  /** Set when editing an existing group; absent for "New group". */
  groupId?: string;
  initialName?: string;
  /** Current members, the viewer included; the viewer is not listed. */
  initialMemberIds?: string[];
  viewerUserId: string | null;
  /** Every colleague except the viewer (the Contacts list). */
  staff: LiveChatStartTarget[];
  staffLoading: boolean;
  onCancel: () => void;
  onSaved: (detail: LiveChatConversationDetail) => void;
}

/** Name a group and tick who is in it, inside the Live Chat panel. */
export function LiveChatGroupEditor({
  groupId,
  initialName = "",
  initialMemberIds = [],
  viewerUserId,
  staff,
  staffLoading,
  onCancel,
  onSaved,
}: Props) {
  const isEdit = Boolean(groupId);
  const [filter, setFilter] = useState("");
  const {
    control,
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<LiveChatGroupFormValues>({
    resolver: zodResolver(liveChatGroupSchema),
    defaultValues: {
      name: initialName,
      memberUserIds: initialMemberIds.filter((id) => id !== viewerUserId),
    },
  });

  const visibleStaff = useMemo(() => {
    const query = filter.trim().toLowerCase();
    if (!query) return staff;
    return staff.filter((person) =>
      [person.displayName, person.roleLabel, person.departmentLabel]
        .join(" ")
        .toLowerCase()
        .includes(query),
    );
  }, [filter, staff]);

  const onSubmit = async (values: LiveChatGroupFormValues) => {
    try {
      const detail = groupId
        ? await updateTenantLiveChatGroup(groupId, values)
        : await createTenantLiveChatGroup(values);
      toast.success(isEdit ? "Group updated" : "Group created");
      onSaved(detail);
    } catch (error) {
      const message =
        error instanceof Error && error.message
          ? error.message
          : "Could not save the group. Please try again.";
      const field = liveChatGroupErrorField(message);
      if (field) {
        setError(field, { type: "server", message });
      } else {
        toast.error(message);
      }
    }
  };

  return (
    <form
      onSubmit={handleSubmit(onSubmit)}
      className="flex flex-col h-full min-h-0"
    >
      <div className={`${SIDE_PANEL_BRAND_HEADER_CLASS} justify-start px-3`}>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-7 w-7 text-white/70 hover:text-white hover:bg-white/10 flex-shrink-0"
          onClick={onCancel}
          aria-label="Back"
        >
          <ArrowLeft className="w-4 h-4" />
        </Button>
        <div
          className={`w-8 h-8 rounded-lg flex items-center justify-center ${SHEET_BRAND_HEADER_TILE_CLASS}`}
        >
          <Users className="w-4 h-4" />
        </div>
        <h2 className={SIDE_PANEL_BRAND_TITLE_CLASS}>
          {isEdit ? "Edit group" : "New group"}
        </h2>
      </div>

      <div className="px-3 py-3 border-b border-gray-200 dark:border-zinc-800 space-y-1 flex-shrink-0">
        <label
          htmlFor="live-chat-group-name"
          className="text-[0.6875rem] text-gray-600 dark:text-zinc-400"
          style={{ fontWeight: 600 }}
        >
          Group name
        </label>
        <Input
          id="live-chat-group-name"
          placeholder="e.g. OPD Doctors"
          className="h-8 text-xs"
          maxLength={80}
          autoFocus
          {...register("name")}
        />
        {errors.name && (
          <p className="text-[0.6875rem] text-red-500">{errors.name.message}</p>
        )}
      </div>

      <Controller
        control={control}
        name="memberUserIds"
        render={({ field }) => {
          const selected = new Set(field.value);
          const toggle = (id: string) => {
            const next = new Set(selected);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            field.onChange([...next]);
          };
          return (
            <>
              <div className="px-3 pt-2 pb-1 flex-shrink-0">
                <div className="flex items-center justify-between mb-1.5">
                  <span
                    className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider"
                    style={{ fontWeight: 600 }}
                  >
                    Members · {selected.size} selected
                  </span>
                </div>
                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
                  <Input
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                    placeholder="Search staff..."
                    className="pl-8 h-8 text-xs"
                  />
                </div>
                {errors.memberUserIds && (
                  <p className="text-[0.6875rem] text-red-500 mt-1">
                    {errors.memberUserIds.message}
                  </p>
                )}
              </div>
              <div className="flex-1 overflow-y-auto">
                {staffLoading && staff.length === 0 ? (
                  <p className="px-4 py-8 text-center text-xs text-gray-500 dark:text-zinc-400">
                    Loading staff...
                  </p>
                ) : visibleStaff.length === 0 ? (
                  <p className="px-4 py-8 text-center text-xs text-gray-500 dark:text-zinc-400">
                    No staff found
                  </p>
                ) : (
                  visibleStaff.map((person) => {
                    const isSelected = selected.has(person.id);
                    return (
                      <button
                        type="button"
                        key={person.id}
                        onClick={() => toggle(person.id)}
                        aria-pressed={isSelected}
                        className="w-full flex items-center gap-3 px-4 py-2 hover:bg-gray-50 dark:hover:bg-zinc-900/50 transition-colors text-left"
                      >
                        <Avatar className="w-8 h-8">
                          <AvatarFallback
                            className="text-[0.625rem] text-white"
                            style={{
                              backgroundColor: "var(--brand-primary)",
                              fontWeight: 600,
                            }}
                          >
                            {person.initials}
                          </AvatarFallback>
                        </Avatar>
                        <div className="flex-1 min-w-0">
                          <p
                            className="text-sm text-gray-900 dark:text-white truncate"
                            style={{ fontWeight: 500 }}
                          >
                            {person.displayName}
                          </p>
                          <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 truncate">
                            {person.roleLabel} · {person.departmentLabel}
                          </p>
                        </div>
                        <span
                          className={`w-5 h-5 rounded-full border flex items-center justify-center flex-shrink-0 ${
                            isSelected
                              ? "border-transparent text-white"
                              : "border-gray-300 dark:border-zinc-600"
                          }`}
                          style={
                            isSelected
                              ? { backgroundColor: "var(--brand-primary)" }
                              : undefined
                          }
                        >
                          {isSelected && <Check className="w-3 h-3" />}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </>
          );
        }}
      />

      <div className="px-3 py-2.5 border-t border-gray-200 dark:border-zinc-800 flex gap-2 flex-shrink-0">
        <Button
          type="button"
          variant="outline"
          className="flex-1 h-9 text-xs"
          onClick={onCancel}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          className="flex-1 h-9 text-xs text-white"
          style={{ backgroundColor: "var(--brand-primary)" }}
          disabled={isSubmitting}
        >
          {isSubmitting
            ? "Saving..."
            : isEdit
              ? "Save changes"
              : "Create group"}
        </Button>
      </div>
    </form>
  );
}
