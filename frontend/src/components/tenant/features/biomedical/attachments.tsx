"use client";

import { useState } from "react";
import { Loader2, Paperclip } from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { clientApi } from "@/lib/client-api";
import { FILE_MANAGER_MAX_UPLOAD_BYTES, fileManagerService, type MediaFile } from "@/services/file-manager.service";
import { normalizeAssetUrl } from "@/lib/asset-url";
import { errorText, Field } from "./shared";

const UPLOAD = "tenant:asset:create";
const READ = "tenant:asset:read";

// A retry after a refused save must not upload the same file again.
const uploaded = new WeakMap<File, string>();

/** Uploads the chosen file, if any, and gives back its id for the record. */
export async function uploadAttachment(file: File | null): Promise<string | null> {
  if (!file) return null;
  const known = uploaded.get(file);
  if (known) return known;
  const saved = await fileManagerService.uploadFile(file);
  uploaded.set(file, saved.id);
  return saved.id;
}

/** File picker for a certificate, report or contract; hidden from users who may not upload. */
export function AttachmentField({ label, onChange }: { label: string; onChange: (file: File | null) => void }) {
  const { permissionSlugs } = useAuth();
  const [error, setError] = useState<string | null>(null);
  if (!hasPermissionSlug(permissionSlugs, UPLOAD)) return null;
  return (
    <Field label={label} hint={error ? undefined : "PDF or photo, up to 10 MB."}>
      <Input
        type="file"
        accept="application/pdf,image/jpeg,image/png,image/webp"
        aria-invalid={!!error}
        onChange={(e) => {
          const file = e.target.files?.[0] ?? null;
          if (file && file.size > FILE_MANAGER_MAX_UPLOAD_BYTES) {
            setError("This file is larger than 10 MB.");
            e.target.value = "";
            onChange(null);
            return;
          }
          setError(null);
          onChange(file);
        }}
      />
      {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
    </Field>
  );
}

/** Opens an attached file in a new tab. */
export function AttachmentLink({ fileId, label }: { fileId: string | null; label: string }) {
  const { permissionSlugs } = useAuth();
  const [busy, setBusy] = useState(false);
  if (!fileId || !(hasPermissionSlug(permissionSlugs, READ) || hasPermissionSlug(permissionSlugs, UPLOAD))) return null;
  const open = async () => {
    // Opened before the request, or the browser treats it as a popup.
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;
    setBusy(true);
    try {
      const file = await clientApi<MediaFile>(`/file-manager/files/${fileId}`, { cache: "no-store" });
      const url = normalizeAssetUrl(file.url);
      if (tab) tab.location.href = url;
      else window.location.href = url;
    } catch (e) {
      tab?.close();
      toast.error(errorText(e, "Could not open the file."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <button type="button" disabled={busy} onClick={() => void open()} className="inline-flex items-center gap-1 text-xs text-primary hover:underline">
      {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Paperclip className="h-3 w-3" />}
      {label}
    </button>
  );
}
