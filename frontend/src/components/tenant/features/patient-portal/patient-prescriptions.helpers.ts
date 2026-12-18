import type { PatientPortalPrescription } from "@/services/patient-portal.service";

type SearchablePrescription = Pick<
  PatientPortalPrescription,
  "doctorName" | "diagnosis" | "medicines"
>;

/**
 * The words of a prescription search, lower-cased. A doctor's title is not
 * part of the name the portal shows ("Mohan Ji"), so "Dr" / "Dr." is dropped
 * and "Dr. Mohan" finds Mohan Ji's prescriptions. A word that merely starts
 * with "dr" (a medicine such as Drotaverine) is kept as typed.
 */
export function prescriptionSearchTerms(query: string): string[] {
  return query
    .toLowerCase()
    .split(/[\s,]+/)
    .map((term) => (term.startsWith("dr.") ? term.slice(3) : term))
    .filter((term) => term && term !== "dr");
}

export interface PrescriptionSearchResult<T extends SearchablePrescription> {
  prescription: T;
  /**
   * The medicines to show: the ones the search named, or all of them when the
   * search matched the doctor or the diagnosis rather than a medicine.
   */
  medicines: T["medicines"];
}

/**
 * Prescriptions matching a search by medicine name, doctor name or diagnosis
 * (A203). Every word has to be found somewhere on the prescription, so
 * "Mohan atorvastatin" narrows to that doctor's prescriptions with that
 * medicine. A medicine search also narrows the medicines shown, so the match
 * is visible instead of buried in an eleven-medicine list.
 */
export function searchPrescriptions<T extends SearchablePrescription>(
  prescriptions: T[],
  query: string,
): PrescriptionSearchResult<T>[] {
  const terms = prescriptionSearchTerms(query);
  if (terms.length === 0) {
    return prescriptions.map((prescription) => ({
      prescription,
      medicines: prescription.medicines,
    }));
  }

  const results: PrescriptionSearchResult<T>[] = [];
  for (const prescription of prescriptions) {
    const doctor = prescription.doctorName.toLowerCase();
    const diagnosis = prescription.diagnosis.toLowerCase();
    const medicineNames = prescription.medicines.map((medicine) =>
      medicine.name.toLowerCase(),
    );
    const matchesAll = terms.every(
      (term) =>
        doctor.includes(term) ||
        diagnosis.includes(term) ||
        medicineNames.some((name) => name.includes(term)),
    );
    if (!matchesAll) {
      continue;
    }

    const namedMedicines = prescription.medicines.filter((_, index) =>
      terms.some((term) => medicineNames[index].includes(term)),
    );
    results.push({
      prescription,
      medicines:
        namedMedicines.length > 0 ? namedMedicines : prescription.medicines,
    });
  }
  return results;
}

/** Where a refill has got to, as one line on the prescription. */
export interface RefillStatusLine {
  tone: "info" | "success" | "warning" | "danger";
  text: string;
}

interface DescribableRefill {
  status: "Pending" | "Dispensed" | "Cancelled";
  fulfilmentMode: "pickup" | "delivery";
  handledAt: string | null;
  delivery: {
    code: string;
    status: "Pending" | "Dispatched" | "Delivered" | "Failed" | "Cancelled";
    dispatchedAt: string | null;
    deliveredAt: string | null;
    failureReason: string | null;
  } | null;
}

function shortDate(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
}

/**
 * The patient's view of a refill: asked for, ready, on the way, delivered.
 * The parcel's own status wins once the pharmacy has put it on its delivery
 * register, since that is the part the patient is waiting on.
 */
export function describeLatestRefill(
  refill: DescribableRefill | null | undefined,
): RefillStatusLine | null {
  if (!refill) return null;
  const delivery = refill.delivery;
  if (delivery) {
    switch (delivery.status) {
      case "Pending":
        return { tone: "info", text: "Your refill is packed and will be sent out soon." };
      case "Dispatched":
        return {
          tone: "info",
          text: `Your refill is on the way${delivery.dispatchedAt ? ` (sent ${shortDate(delivery.dispatchedAt)})` : ""}.`,
        };
      case "Delivered":
        return {
          tone: "success",
          text: `Delivered${delivery.deliveredAt ? ` on ${shortDate(delivery.deliveredAt)}` : ""}.`,
        };
      case "Failed":
        return {
          tone: "danger",
          text: delivery.failureReason
            ? `The delivery could not be completed: ${delivery.failureReason}. The pharmacy will contact you.`
            : "The delivery could not be completed. The pharmacy will contact you.",
        };
      case "Cancelled":
        return { tone: "warning", text: "The delivery was cancelled. Please contact the pharmacy." };
    }
  }
  if (refill.status === "Cancelled") {
    return { tone: "danger", text: "The pharmacy could not fill this refill." };
  }
  if (refill.status === "Dispensed") {
    return refill.fulfilmentMode === "delivery"
      ? { tone: "info", text: "Your refill is ready and will be sent out soon." }
      : {
          tone: "success",
          text: `Your refill was dispensed${refill.handledAt ? ` on ${shortDate(refill.handledAt)}` : ""}.`,
        };
  }
  return refill.fulfilmentMode === "delivery"
    ? { tone: "info", text: "Refill requested for home delivery. The pharmacy will confirm." }
    : { tone: "info", text: "Refill requested. Collect it from the pharmacy once it is ready." };
}
