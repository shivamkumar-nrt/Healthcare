"use client";
import { useCallback, useEffect, useState } from "react";
import { RotateCcw, Save } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  pharmacyService,
  type PharmacyMessageTemplate,
} from "@/services/pharmacy.service";

/**
 * The wording of every message the pharmacy sends a patient (§6).
 *
 * All four were written in code — the invoice covering note, the refill
 * reminder, the recall notice, the course nudge. Good defaults, and
 * unchangeable, so a clinic that wanted to sign off as "Dr Sharma's clinic"
 * rather than by its legal name had to file a ticket.
 *
 * Two things this editor is careful about:
 *
 *  - **It shows the built-in wording, not a blank box.** A clinic that has
 *    never edited a message can read exactly what is going out and change one
 *    line of it, rather than having to reconstruct the whole thing from
 *    scratch to alter a greeting.
 *  - **"Use the default" switches the clinic's version off rather than
 *    deleting it.** Somebody spent time on those words; getting the default
 *    back should not cost them.
 *
 * Placeholders are validated server-side at save. That is deliberate: the send
 * happens at six in the morning to a hundred people, and the save happens with
 * somebody looking at the screen.
 */

const LANGUAGE_LABEL: Record<string, string> = {
  en: "English",
  hi: "हिन्दी",
};

export function MessageTemplatesSection() {
  const { can } = useAuth();
  const canSave = can("pharmacy.dispensing", "issue");
  const [templates, setTemplates] = useState<PharmacyMessageTemplate[]>([]);
  const [drafts, setDrafts] = useState<
    Record<string, { title: string; body: string }>
  >({});
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [savingKey, setSavingKey] = useState<string | null>(null);

  const keyOf = (row: PharmacyMessageTemplate) =>
    `${row.templateKey}:${row.language}`;

  const load = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const rows = await pharmacyService.listMessageTemplates();
      setTemplates(rows);
      setDrafts(
        Object.fromEntries(
          rows.map((row) => [
            `${row.templateKey}:${row.language}`,
            { title: row.title, body: row.body },
          ]),
        ),
      );
    } catch (error) {
      // Reported inside the panel rather than as a toast. This is one section
      // of a settings page somebody probably opened for something else, and a
      // floating "Internal server error" reads as though the whole page
      // failed when the rest of it is fine.
      setLoadError(
        error instanceof Error
          ? error.message
          : "Could not load the message wording.",
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async (row: PharmacyMessageTemplate, isActive: boolean) => {
    const key = keyOf(row);
    const draft = drafts[key] ?? { title: row.title, body: row.body };
    setSavingKey(key);
    try {
      await pharmacyService.saveMessageTemplate({
        templateKey: row.templateKey,
        language: row.language,
        title: draft.title,
        body: draft.body,
        isActive,
      });
      toast.success(
        isActive ? "Wording saved" : "Reverted to the built-in wording",
      );
      await load();
    } catch (error) {
      // The server refuses unknown placeholders and says which ones, so its
      // message is more useful than anything this screen could invent.
      toast.error(
        error instanceof Error ? error.message : "Could not save the wording",
      );
    } finally {
      setSavingKey(null);
    }
  };

  if (isLoading && templates.length === 0) {
    return (
      <p className="text-sm text-gray-400 dark:text-zinc-500 py-6 text-center">
        Loading message wording&hellip;
      </p>
    );
  }

  if (loadError) {
    return (
      <div className="px-4 py-3 rounded-lg border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-900/20">
        <p className="text-xs text-amber-800 dark:text-amber-300">
          The message wording could not be loaded, so patients are receiving
          the built-in text. Everything else on this page is unaffected.
        </p>
        <p className="mt-1 text-[0.6875rem] text-amber-700 dark:text-amber-400">
          {loadError}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <p className="text-xs text-gray-500 dark:text-zinc-400">
        These are the exact words patients receive. Anything in{" "}
        <code className="px-1 rounded bg-gray-100 dark:bg-zinc-800">
          {"{{braces}}"}
        </code>{" "}
        is filled in when the message is sent &mdash; each message lists the
        ones it knows about, and a placeholder it does not know is refused when
        you save rather than reaching a patient as literal text.
      </p>

      {templates.map((row) => {
        const key = keyOf(row);
        const draft = drafts[key] ?? { title: row.title, body: row.body };
        const dirty = draft.title !== row.title || draft.body !== row.body;

        return (
          <div
            key={key}
            className="rounded-lg border border-gray-200 dark:border-zinc-800 p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p
                  className="text-sm text-gray-900 dark:text-white"
                  style={{ fontWeight: 500 }}
                >
                  {row.label}
                  <span className="ml-2 text-xs text-gray-400 dark:text-zinc-500">
                    {LANGUAGE_LABEL[row.language] ?? row.language}
                  </span>
                </p>
                <p className="text-[0.6875rem] text-gray-400 dark:text-zinc-500 mt-0.5">
                  {row.isCustom
                    ? "Your clinic's wording"
                    : "Built-in wording — not yet changed"}
                </p>
              </div>

              {canSave ? (
              <div className="flex gap-2">
                {row.isCustom ? (
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs"
                    disabled={savingKey === key}
                    onClick={() => void save(row, false)}
                  >
                    <RotateCcw className="w-3.5 h-3.5 mr-1" />
                    Use the default
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  className="h-8 text-xs"
                  disabled={!dirty || savingKey === key}
                  onClick={() => void save(row, true)}
                >
                  <Save className="w-3.5 h-3.5 mr-1" />
                  {savingKey === key ? "Saving..." : "Save wording"}
                </Button>
              </div>
              ) : null}
            </div>

            <div>
              <Label className="mb-1.5 block text-xs font-medium">
                Subject line
              </Label>
              <Input
                value={draft.title}
                onChange={(event) =>
                  setDrafts((current) => ({
                    ...current,
                    [key]: { ...draft, title: event.target.value },
                  }))
                }
                maxLength={200}
              />
            </div>

            <div>
              <Label className="mb-1.5 block text-xs font-medium">Message</Label>
              <Textarea
                value={draft.body}
                onChange={(event) =>
                  setDrafts((current) => ({
                    ...current,
                    [key]: { ...draft, body: event.target.value },
                  }))
                }
                rows={4}
                maxLength={4000}
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {row.placeholders.map((name) => (
                <button
                  key={name}
                  type="button"
                  onClick={() =>
                    setDrafts((current) => ({
                      ...current,
                      [key]: { ...draft, body: `${draft.body}{{${name}}}` },
                    }))
                  }
                  className="text-[0.625rem] px-1.5 py-0.5 rounded border border-gray-200 dark:border-zinc-700 text-gray-500 dark:text-zinc-400 hover:bg-gray-50 dark:hover:bg-zinc-800"
                >
                  {`{{${name}}}`}
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
