"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Pencil, Plus, Power, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  bloodBankBanksService,
  type BloodBankStorageLocation,
} from "@/services/blood-bank-banks.service";
import { BloodBankConfirmDialog } from "./BloodBankBanksConfirmDialog";
import {
  BloodBankStorageDialog,
  type StorageDialogState,
} from "./BloodBankBanksStorageDialog";
import {
  BloodBankEmptyState,
  BloodBankErrorBanner,
  BloodBankStatusBadge,
  useBloodBankCan,
} from "./blood-bank-ui";
import { buildListQuery, humanizeStatus } from "./blood-bank.helpers";
import {
  buildStorageTree,
  type StorageLevel,
  type StorageTreeNode,
} from "./banks.validation";

const PAGE_LIMIT = 100;
const MAX_PAGES = 20;
const CHILD_LEVEL: Record<StorageLevel, StorageLevel | null> = {
  AREA: "UNIT",
  UNIT: "SHELF",
  SHELF: null,
};

async function loadAllLocations(bloodBankId: string) {
  const all: BloodBankStorageLocation[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const response = await bloodBankBanksService.listStorage(
      buildListQuery({
        page,
        limit: PAGE_LIMIT,
        sortBy: "code:ASC",
        filters: { bloodBankId },
      }),
    );
    all.push(...response.data);
    if (page >= (response.meta.totalPages ?? 1)) break;
  }
  return all;
}

export function BloodBankStoragePanel({ bloodBankId }: { bloodBankId: string }) {
  const can = useBloodBankCan();
  const canCreate = can("tenant:blood_bank.storage:create");
  const canUpdate = can("tenant:blood_bank.storage:update");

  const [locations, setLocations] = useState<BloodBankStorageLocation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<StorageDialogState | null>(null);
  const [toggling, setToggling] = useState<BloodBankStorageLocation | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setLocations(await loadAllLocations(bloodBankId));
    } catch (caught) {
      const message =
        caught instanceof Error ? caught.message : "Failed to load storage locations";
      setError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, [bloodBankId]);

  useEffect(() => {
    void load();
  }, [load]);

  const tree = useMemo(() => buildStorageTree(locations), [locations]);

  const renderNode = (node: StorageTreeNode<BloodBankStorageLocation>) => {
    const childLevel = CHILD_LEVEL[node.level];
    return (
      <li key={node.id}>
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md px-2 py-1.5 hover:bg-gray-50 dark:hover:bg-zinc-900/60">
          <div className="flex min-w-0 items-center gap-2">
            <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[0.625rem] uppercase tracking-wide text-gray-500 dark:bg-zinc-800 dark:text-zinc-400">
              {humanizeStatus(node.level)}
            </span>
            <span className="truncate text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
              {node.name}
            </span>
            <span className="text-xs text-gray-500 dark:text-zinc-400">{node.code}</span>
            <BloodBankStatusBadge status={node.status} />
          </div>
          <div className="flex items-center gap-1">
            {canCreate && childLevel && node.status === "ACTIVE" ? (
              <Button
                variant="ghost"
                size="xs"
                onClick={() =>
                  setDialog({ presetLevel: childLevel, presetParentId: node.id })
                }
              >
                <Plus /> Add {childLevel.toLowerCase()}
              </Button>
            ) : null}
            {canUpdate ? (
              <>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Edit ${node.name}`}
                  onClick={() => setDialog({ editing: node })}
                >
                  <Pencil />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`${node.status === "ACTIVE" ? "Deactivate" : "Activate"} ${node.name}`}
                  onClick={() => setToggling(node)}
                >
                  <Power />
                </Button>
              </>
            ) : null}
          </div>
        </div>
        {node.children.length > 0 ? (
          <ul className="ml-4 border-l border-gray-200 pl-2 dark:border-zinc-800">
            {node.children.map(renderNode)}
          </ul>
        ) : null}
      </li>
    );
  };

  const deactivating = toggling?.status === "ACTIVE";

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
            Storage locations
          </h3>
          <p className="text-xs text-gray-500 dark:text-zinc-400">
            Area, then unit, then shelf. Stock is placed on a shelf.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="icon-sm"
            aria-label="Refresh storage locations"
            title="Refresh storage locations"
            disabled={loading}
            onClick={() => void load()}
          >
            <RefreshCw className={loading ? "animate-spin" : ""} />
          </Button>
          {canCreate ? (
            <Button size="sm" onClick={() => setDialog({ presetLevel: "AREA" })}>
              <Plus /> Add area
            </Button>
          ) : null}
        </div>
      </div>

      {error ? <BloodBankErrorBanner message={error} /> : null}

      {loading && locations.length === 0 ? (
        <div className="space-y-2">
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-11/12" />
          <Skeleton className="h-8 w-10/12" />
        </div>
      ) : tree.length === 0 && !error ? (
        <BloodBankEmptyState
          title="No storage locations yet"
          description="Add an area (for example a cold room), then units and shelves under it."
        />
      ) : (
        <ul className="space-y-0.5">{tree.map(renderNode)}</ul>
      )}

      <BloodBankStorageDialog
        bloodBankId={bloodBankId}
        locations={locations}
        state={dialog}
        onClose={() => setDialog(null)}
        onSaved={() => void load()}
      />

      <BloodBankConfirmDialog
        open={toggling !== null}
        onOpenChange={(open) => {
          if (!open) setToggling(null);
        }}
        title={`${deactivating ? "Deactivate" : "Activate"} ${toggling?.name ?? "location"}?`}
        description={
          deactivating
            ? "Deactivation is refused while child locations are active or stock is held here."
            : "The location can be used for stock again."
        }
        confirmLabel={deactivating ? "Deactivate" : "Activate"}
        destructive={deactivating}
        onConfirm={async () => {
          if (!toggling) return;
          await bloodBankBanksService.setStorageStatus(
            toggling.id,
            deactivating ? "INACTIVE" : "ACTIVE",
          );
          toast.success(`${toggling.name} ${deactivating ? "deactivated" : "activated"}`);
          await load();
        }}
      />
    </section>
  );
}
