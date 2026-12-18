"use client";

import { useCallback, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  APPOINTMENT_SEARCH_SCOPES,
  APPOINTMENT_SEARCH_SCOPE_LABELS,
  resolveAppointmentSearchRange,
  shouldRunAppointmentSearch,
  type AppointmentSearchScope,
} from "@/components/tenant/features/schedule/appointment-search.helpers";
import {
  procedureWorkflowService,
  type ProcedureScheduledCase,
} from "@/services/procedure-workflow.service";
import {
  PROCEDURE_STATUS_COLORS,
  PROCEDURE_STATUS_SEQUENCE,
  formatProcedureCalendarTime,
  procedureTimeToMinutes,
} from "./procedure-calendar.helpers";

/**
 * Finding a booking that is not on the day in view.
 *
 * The calendar shows one date and the list is bounded by the same filters, so
 * "when is Mrs Sharma's peel?" had no answer short of stepping through days.
 * The OPD calendar has had this for a while; this is the same dialog asking the
 * same questions of a different table.
 *
 * The scoping helpers are OPD's own — `today / future / past / next 3 months /
 * all time`, and the rule that a one-character query is not worth a round trip.
 * They are named for appointments and are entirely generic: reception means the
 * same thing by "future" whichever kind of booking they are hunting for, and
 * two copies of that would be two things to keep in step.
 */
export function ProcedureSearchDialog({
  open,
  onOpenChange,
  onSelect,
  branchId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (item: ProcedureScheduledCase) => void;
  branchId?: string;
}) {
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<AppointmentSearchScope>("all");
  const [status, setStatus] = useState("all");
  const [results, setResults] = useState<ProcedureScheduledCase[]>([]);
  const [searching, setSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [failed, setFailed] = useState(false);

  const runSearch = useCallback(async () => {
    if (!shouldRunAppointmentSearch(query, status, scope)) {
      return;
    }

    setSearching(true);
    try {
      const today = new Date().toISOString().slice(0, 10);
      const range = resolveAppointmentSearchRange(scope, today);
      const response = await procedureWorkflowService.listScheduledCases({
        search: query.trim(),
        status,
        ...(branchId ? { branchId } : {}),
        ...(range.dateFrom ? { scheduledDateFrom: range.dateFrom } : {}),
        ...(range.dateTo ? { scheduledDateTo: range.dateTo } : {}),
        limit: 25,
      });
      setResults(response.data);
      setFailed(false);
    } catch {
      /*
       * A failed search must not read as an empty one.
       *
       * This swallowed the error and rendered "No procedures match that
       * search", which is a statement about the data — so a 500 from the
       * server looked exactly like a patient who is not booked. It said that
       * for a fortnight against an endpoint that answered 500 every time.
       */
      setResults([]);
      setFailed(true);
    } finally {
      setSearching(false);
      setHasSearched(true);
    }
  }, [branchId, query, scope, status]);

  const canSearch = shouldRunAppointmentSearch(query, status, scope);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) {
          setResults([]);
          setHasSearched(false);
        }
      }}
    >
      <DialogContent
        /* Consistent with every other procedure dialog: the close button is
           the way out, not a click on whatever happens to be behind. */
        onInteractOutside={(event) => event.preventDefault()}
        onEscapeKeyDown={(event) => event.preventDefault()}
        className="max-h-[85vh] sm:max-w-[600px]"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Search className="h-4 w-4" />
            Search Procedures
          </DialogTitle>
          <DialogDescription>
            Search by patient, procedure, code or room across any date.
          </DialogDescription>
        </DialogHeader>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            void runSearch();
          }}
          className="space-y-3"
        >
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Patient, procedure, code or room"
            autoFocus
          />
          <div className="grid grid-cols-2 gap-2">
            <Select
              value={scope}
              onValueChange={(value) =>
                setScope(value as AppointmentSearchScope)
              }
            >
              <SelectTrigger className="h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {APPOINTMENT_SEARCH_SCOPES.map((option) => (
                  <SelectItem key={option} value={option}>
                    {APPOINTMENT_SEARCH_SCOPE_LABELS[option]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger className="h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                {PROCEDURE_STATUS_SEQUENCE.map((option) => (
                  <SelectItem key={option} value={option}>
                    {option}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button
            type="submit"
            size="sm"
            className="w-full"
            disabled={!canSearch || searching}
          >
            {searching ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : (
              <Search className="mr-1.5 h-3.5 w-3.5" />
            )}
            Search
          </Button>
        </form>

        <div className="max-h-[46vh] space-y-1.5 overflow-y-auto">
          {hasSearched && !searching && results.length === 0 ? (
            <p
              className={`py-6 text-center text-xs ${failed ? "text-red-500" : "text-gray-500 dark:text-zinc-400"}`}
            >
              {failed
                ? "Search could not be completed. Please try again."
                : "No procedures match that search."}
            </p>
          ) : null}

          {results.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelect(item)}
              className="flex w-full items-center gap-3 rounded-lg border border-gray-200 px-3 py-2 text-left transition-colors hover:border-[var(--brand-primary)] dark:border-zinc-800"
            >
              <div className="min-w-0 flex-1">
                <p
                  className="truncate text-sm text-gray-900 dark:text-white"
                  style={{ fontWeight: 600 }}
                >
                  {item.patientName}
                  <span className="ml-1.5 text-[0.6875rem] text-gray-400 dark:text-zinc-500">
                    {item.patientNumber}
                  </span>
                </p>
                <p className="truncate text-xs text-gray-500 dark:text-zinc-400">
                  {item.procedureName}
                  {item.roomLabel ? ` · ${item.roomLabel}` : ""}
                </p>
              </div>
              {/* The date is the reason this dialog exists — it is what the
                  calendar could not tell you — so it is not truncated away. */}
              <div className="shrink-0 text-right">
                <p className="text-xs text-gray-900 dark:text-white">
                  {item.scheduledDate}
                </p>
                <p className="text-[0.6875rem] text-gray-400 dark:text-zinc-500">
                  {formatProcedureCalendarTime(
                    procedureTimeToMinutes(item.scheduledTime),
                  )}
                </p>
              </div>
              <span
                className={`shrink-0 rounded px-1.5 py-0.5 text-[0.625rem] ${PROCEDURE_STATUS_COLORS[item.status]}`}
              >
                {item.status}
              </span>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
