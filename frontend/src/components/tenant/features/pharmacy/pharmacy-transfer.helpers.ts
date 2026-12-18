export type PharmacyTransferSourceMode = "warehouse" | "pharmacy";

export interface PharmacyTransferMedicine {
  id: string;
  name: string;
  code?: string;
}

export interface PharmacyTransferDestination {
  id: string;
  name: string;
  code?: string;
  /** Null for a pharmacy with no godown behind it. */
  warehouseId: string | null;
}

export interface PharmacyTransferBalance {
  medicineId: string;
  locationType: "warehouse" | "pharmacy";
  warehouseId: string | null;
  pharmacyId: string | null;
  stockQty: number;
}

export interface PharmacyTransferPlanInput {
  sourceMode: PharmacyTransferSourceMode;
  medicines: PharmacyTransferMedicine[];
  destinations: PharmacyTransferDestination[];
  balances: PharmacyTransferBalance[];
  destinationPharmacyIds: string[];
  quantity: number;
  sourcePharmacyId?: string;
}

export interface PlannedPharmacyTransfer {
  medicineId: string;
  medicineName: string;
  destinationPharmacyId: string;
  destinationPharmacyName: string;
  quantity: number;
  sourceWarehouseId?: string;
  sourcePharmacyId?: string;
}

export interface RejectedPharmacyTransfer {
  medicineId: string;
  medicineName: string;
  destinationPharmacyId: string;
  destinationPharmacyName: string;
  availableQty: number;
  requiredQty: number;
  reason: string;
}

interface CandidateTransfer extends PlannedPharmacyTransfer {
  sourceKey: string;
  availableQty: number;
}

export function buildPharmacyTransferPlan(input: PharmacyTransferPlanInput) {
  const quantity = Math.trunc(Number(input.quantity || 0));
  const destinationsById = new Map(
    input.destinations.map((destination) => [destination.id, destination]),
  );
  const selectedDestinationIds = Array.from(
    new Set(input.destinationPharmacyIds),
  );
  const candidates: CandidateTransfer[] = [];
  const rejectedTransfers: RejectedPharmacyTransfer[] = [];

  for (const medicine of input.medicines) {
    for (const destinationId of selectedDestinationIds) {
      const destination = destinationsById.get(destinationId);
      if (!destination) {
        rejectedTransfers.push({
          medicineId: medicine.id,
          medicineName: medicine.name,
          destinationPharmacyId: destinationId,
          destinationPharmacyName: "Unknown pharmacy",
          availableQty: 0,
          requiredQty: quantity,
          reason: "Destination pharmacy is not available.",
        });
        continue;
      }

      if (quantity <= 0) {
        rejectedTransfers.push({
          medicineId: medicine.id,
          medicineName: medicine.name,
          destinationPharmacyId: destination.id,
          destinationPharmacyName: destination.name,
          availableQty: 0,
          requiredQty: quantity,
          reason: "Quantity must be greater than zero.",
        });
        continue;
      }

      if (input.sourceMode === "pharmacy") {
        if (!input.sourcePharmacyId) {
          rejectedTransfers.push({
            medicineId: medicine.id,
            medicineName: medicine.name,
            destinationPharmacyId: destination.id,
            destinationPharmacyName: destination.name,
            availableQty: 0,
            requiredQty: quantity,
            reason: "Source pharmacy is required.",
          });
          continue;
        }

        if (input.sourcePharmacyId === destination.id) {
          rejectedTransfers.push({
            medicineId: medicine.id,
            medicineName: medicine.name,
            destinationPharmacyId: destination.id,
            destinationPharmacyName: destination.name,
            availableQty: 0,
            requiredQty: quantity,
            reason: "Destination must be different from the source pharmacy.",
          });
          continue;
        }

        const sourceBalance = input.balances.find(
          (balance) =>
            balance.medicineId === medicine.id &&
            balance.locationType === "pharmacy" &&
            balance.pharmacyId === input.sourcePharmacyId,
        );
        candidates.push({
          medicineId: medicine.id,
          medicineName: medicine.name,
          destinationPharmacyId: destination.id,
          destinationPharmacyName: destination.name,
          sourcePharmacyId: input.sourcePharmacyId,
          quantity,
          sourceKey: `pharmacy:${input.sourcePharmacyId}`,
          availableQty: sourceBalance?.stockQty ?? 0,
        });
        continue;
      }

      if (!destination.warehouseId) {
        rejectedTransfers.push({
          medicineId: medicine.id,
          medicineName: medicine.name,
          destinationPharmacyId: destination.id,
          destinationPharmacyName: destination.name,
          availableQty: 0,
          requiredQty: quantity,
          reason: "Destination pharmacy has no linked warehouse.",
        });
        continue;
      }

      const sourceBalance = input.balances.find(
        (balance) =>
          balance.medicineId === medicine.id &&
          balance.locationType === "warehouse" &&
          balance.warehouseId === destination.warehouseId,
      );
      candidates.push({
        medicineId: medicine.id,
        medicineName: medicine.name,
        destinationPharmacyId: destination.id,
        destinationPharmacyName: destination.name,
        sourceWarehouseId: destination.warehouseId,
        quantity,
        sourceKey: `warehouse:${destination.warehouseId}`,
        availableQty: sourceBalance?.stockQty ?? 0,
      });
    }
  }

  const candidatesBySource = new Map<string, CandidateTransfer[]>();
  for (const candidate of candidates) {
    const key = `${candidate.medicineId}:${candidate.sourceKey}`;
    const group = candidatesBySource.get(key) ?? [];
    group.push(candidate);
    candidatesBySource.set(key, group);
  }

  const validTransfers: PlannedPharmacyTransfer[] = [];
  for (const group of candidatesBySource.values()) {
    const requiredQty = group.length * quantity;
    const availableQty = group[0]?.availableQty ?? 0;
    if (availableQty < requiredQty) {
      for (const candidate of group) {
        rejectedTransfers.push({
          medicineId: candidate.medicineId,
          medicineName: candidate.medicineName,
          destinationPharmacyId: candidate.destinationPharmacyId,
          destinationPharmacyName: candidate.destinationPharmacyName,
          availableQty,
          requiredQty,
          reason: `Available ${availableQty}, required ${requiredQty}.`,
        });
      }
      continue;
    }

    validTransfers.push(
      ...group.map((candidate) => ({
        medicineId: candidate.medicineId,
        medicineName: candidate.medicineName,
        destinationPharmacyId: candidate.destinationPharmacyId,
        destinationPharmacyName: candidate.destinationPharmacyName,
        quantity: candidate.quantity,
        sourceWarehouseId: candidate.sourceWarehouseId,
        sourcePharmacyId: candidate.sourcePharmacyId,
      })),
    );
  }

  return {
    validTransfers,
    rejectedTransfers,
  };
}
