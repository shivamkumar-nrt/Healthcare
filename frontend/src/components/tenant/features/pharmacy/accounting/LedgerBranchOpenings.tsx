"use client";

import { useEffect, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  branchesService,
  type BranchOption,
} from "@/services/branches.service";
import {
  pharmacyAccountingService,
  type BalanceSide,
  type LedgerBranchOpening,
} from "@/services/pharmacy-accounting.service";

import { errorMessage } from "./accounting-ui";
import {
  branchOpeningSchema,
  type BranchOpeningFormValues,
} from "./ledger-branch-openings.helpers";

/**
 * Each branch's own opening for one ledger.
 *
 * The opening above is the clinic's figure and carries no branch, so a branch's
 * books used to open from zero. A figure entered here is what that branch's
 * statements and trial balance open from; leaving it at zero keeps the old
 * behaviour. Shown only for a saved ledger in a clinic with more than one
 * branch — with one branch there is nothing to split.
 */

function BranchOpeningRow({
  ledgerId,
  branch,
  current,
  canEdit,
  onSaved,
}: {
  ledgerId: string;
  branch: BranchOption;
  current: LedgerBranchOpening | undefined;
  canEdit: boolean;
  onSaved: (rows: LedgerBranchOpening[]) => void;
}) {
  const {
    control,
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting, isDirty },
    reset,
  } = useForm<BranchOpeningFormValues>({
    resolver: zodResolver(branchOpeningSchema),
    values: {
      openingBalance: current ? String(current.openingBalance) : "",
      openingBalanceType: current?.openingBalanceType ?? "Dr",
    },
  });

  const save = async (values: BranchOpeningFormValues) => {
    try {
      const rows = await pharmacyAccountingService.setBranchOpening(
        ledgerId,
        branch.id,
        {
          openingBalance: Number(values.openingBalance || 0),
          openingBalanceType: values.openingBalanceType as BalanceSide,
        },
      );
      onSaved(rows);
      reset(values);
      toast.success(`Opening saved for ${branch.name}.`);
    } catch (error) {
      const message = errorMessage(error, "Could not save the opening.");
      if (/opening ?balance|amount/i.test(message)) {
        setError("openingBalance", { type: "server", message });
      } else if (/type|side|dr|cr/i.test(message)) {
        setError("openingBalanceType", { type: "server", message });
      } else {
        toast.error(message);
      }
    }
  };

  return (
    <form
      onSubmit={handleSubmit(save)}
      className="grid grid-cols-[1fr_auto] items-start gap-2 sm:grid-cols-[minmax(0,1fr)_140px_80px_auto]"
    >
      <div className="col-span-2 pt-2 text-sm sm:col-span-1">
        {branch.name}
        {branch.isPrimary ? (
          <span className="ml-1 text-xs text-muted-foreground">(primary)</span>
        ) : null}
      </div>
      <div>
        <Input
          type="number"
          step="0.01"
          min="0"
          placeholder="0.00"
          disabled={!canEdit}
          aria-label={`Opening balance for ${branch.name}`}
          aria-invalid={Boolean(errors.openingBalance)}
          {...register("openingBalance")}
          className="h-9 text-sm"
        />
        {errors.openingBalance ? (
          <p className="mt-1 text-xs text-destructive">
            {errors.openingBalance.message}
          </p>
        ) : null}
      </div>
      <Controller
        control={control}
        name="openingBalanceType"
        render={({ field }) => (
          <Select
            value={field.value}
            onValueChange={field.onChange}
            disabled={!canEdit}
          >
            <SelectTrigger
              className="h-9 text-sm"
              aria-label={`Side for ${branch.name}`}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="Dr">Dr</SelectItem>
              <SelectItem value="Cr">Cr</SelectItem>
            </SelectContent>
          </Select>
        )}
      />
      <Button
        type="submit"
        size="sm"
        variant="outline"
        className="h-9"
        disabled={!canEdit || !isDirty || isSubmitting}
      >
        {isSubmitting ? "Saving…" : "Save"}
      </Button>
    </form>
  );
}

export function LedgerBranchOpenings({
  ledgerId,
  canEdit,
}: {
  ledgerId: string;
  canEdit: boolean;
}) {
  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [openings, setOpenings] = useState<LedgerBranchOpening[]>([]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      branchesService.getBranchOptions(),
      pharmacyAccountingService.listBranchOpenings(ledgerId),
    ])
      .then(([branchRows, openingRows]) => {
        if (!active) return;
        setBranches(
          (branchRows ?? []).filter((branch) => branch.isActive !== false),
        );
        setOpenings(openingRows ?? []);
        setFailed(false);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [ledgerId]);

  if (failed) {
    return (
      <p className="text-xs text-muted-foreground">
        Branch openings could not be loaded.
      </p>
    );
  }
  if (branches.length < 2) return null;

  return (
    <div className="space-y-2 rounded-lg border border-border p-3">
      <div>
        <p className="text-sm font-medium">Opening per branch</p>
        <p className="text-xs text-muted-foreground">
          What each branch&apos;s own books open from. Blank or 0 opens that
          branch from zero; the clinic view above is not affected.
        </p>
      </div>
      {branches.map((branch) => (
        <BranchOpeningRow
          key={branch.id}
          ledgerId={ledgerId}
          branch={branch}
          current={openings.find((row) => row.branchId === branch.id)}
          canEdit={canEdit}
          onSaved={setOpenings}
        />
      ))}
    </div>
  );
}
