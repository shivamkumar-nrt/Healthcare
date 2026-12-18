'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Check, Loader2, MapPin, Snowflake } from 'lucide-react';
import { useToast } from '@/lib/toast';
import { locationMastersApi, type StorageNode } from '@/lib/pharmacyApi';
import { placementsApi } from '@/lib/api/placementsApi';
import {
  draftFromPlacements,
  placementPayload,
  setPrimaryPlacement,
  shelfChoices,
  togglePlacement,
  type PlacementDraft,
} from '@/lib/itemPlacements';
import { Modal, Notice, buttonClass } from '@/components/ui/form';

/**
 * Which shelves of this branch an item stands on, one of them primary.
 *
 * The same list-and-dialog shape as the storage masters: tick the shelves,
 * pick the primary (where a picker is sent first), save. Only this branch's
 * shelves are offered; the server refuses any other.
 */
export function ItemShelvesModal({
  medicineId,
  medicineName,
  branchId,
  branchName,
  onClose,
  onSaved,
}: {
  medicineId: string;
  medicineName: string;
  branchId: string;
  branchName: string;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}) {
  const toast = useToast();
  const [nodes, setNodes] = useState<StorageNode[]>([]);
  const [draft, setDraft] = useState<PlacementDraft>({ selected: [], primaryId: null });
  const [loadedIds, setLoadedIds] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [tree, current] = await Promise.all([
          locationMastersApi.storage({ branchId, includeInactive: true }),
          placementsApi.list(medicineId, branchId),
        ]);
        if (cancelled) return;
        setNodes(tree);
        setDraft(draftFromPlacements(current.placements));
        setLoadedIds(current.placements.map((placement) => placement.storageLocationId));
      } catch (error) {
        if (!cancelled) setLoadError(error instanceof Error ? error.message : 'Could not load the shelves.');
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [medicineId, branchId]);

  const choices = useMemo(
    () => shelfChoices(nodes, { current: loadedIds, coldChainOnly: false }),
    [nodes, loadedIds],
  );

  const save = async () => {
    setIsSaving(true);
    const saved = await toast.run(
      () => placementsApi.replace(medicineId, { branchId, locations: placementPayload(draft) }),
      {
        success: draft.selected.length
          ? `${medicineName}: shelves saved.`
          : `${medicineName} is off every shelf in ${branchName}.`,
        failure: 'Could not save the shelves.',
      },
    );
    setIsSaving(false);
    if (saved) await onSaved();
  };

  return (
    <Modal
      title={`Shelves · ${medicineName}`}
      description={`Where it stands in ${branchName}. The primary shelf is where a picker is sent first.`}
      icon={MapPin}
      size="md"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button
            type="button"
            onClick={save}
            disabled={isSaving || isLoading || Boolean(loadError)}
            className={buttonClass.primary}
          >
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            Save
          </button>
        </>
      }
    >
      {isLoading ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="w-4 h-4 animate-spin" />
          Loading…
        </p>
      ) : loadError ? (
        <Notice tone="danger">{loadError}</Notice>
      ) : choices.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No racks or shelves in this branch yet. Lay them out under Masters › Racks / Locations.
        </p>
      ) : (
        <div className="space-y-3">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-[11px] uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="text-left px-3 py-2 font-medium">On it</th>
                <th className="text-left px-3 py-2 font-medium">Location</th>
                <th className="text-left px-3 py-2 font-medium">Primary</th>
              </tr>
            </thead>
            <tbody>
              {choices.map((node) => {
                const isOn = draft.selected.includes(node.id);
                return (
                  <tr key={node.id} className="border-t border-border">
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        checked={isOn}
                        onChange={() => setDraft((current) => togglePlacement(current, node.id))}
                        aria-label={`Stands on ${node.fullCode}`}
                      />
                    </td>
                    <td className="px-3 py-2">
                      <div className="font-mono text-xs text-foreground flex items-center gap-1.5">
                        {node.fullCode}
                        {node.isRefrigerated && <Snowflake className="w-3.5 h-3.5 text-info" />}
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        {node.name}
                        {!node.isActive && <span className="ml-1.5 uppercase tracking-wide">retired</span>}
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="radio"
                        name="primary-shelf"
                        checked={isOn && draft.primaryId === node.id}
                        onChange={() => setDraft((current) => setPrimaryPlacement(current, node.id))}
                        aria-label={`Primary shelf ${node.fullCode}`}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {draft.selected.length > 1 && (
            <p className="text-xs text-muted-foreground">
              Stock is not counted per shelf, so each of these shelves shows the branch&apos;s whole stock of
              the item, marked as split.
            </p>
          )}
        </div>
      )}
    </Modal>
  );
}
