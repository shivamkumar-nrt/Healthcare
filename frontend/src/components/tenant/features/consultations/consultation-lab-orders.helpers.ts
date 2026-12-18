import { z } from "zod";
import { refineUniqueLabTests } from "@/components/tenant/features/lab/lab-order-form.validation";
import type {
  LabOrder,
  LabOrderPriority,
  LabTest,
} from "@/services/lab.service";

export interface ConsultationLabOrderDraftTest {
  testId: string;
  testName: string;
  shortName?: string;
  price: number;
  sampleType?: string;
  fastingRequired?: boolean;
}

export interface ConsultationLabOrderDraft {
  draftId: string;
  labOrderId?: string;
  /** The saved order's status; a reported order's tests cannot change. */
  status?: string;
  priority: LabOrderPriority;
  tests: ConsultationLabOrderDraftTest[];
  discount: number;
  notes: string;
  clinicalNotes: string;
  /** Already-uploaded report on the saved order (display only). */
  reportFileUrl?: string | null;
  reportFileName?: string | null;
  /**
   * A report from an outside lab, attached in the form and imported once the
   * order saves: AI reads it into the tests it covers, which are then not
   * billed and are reported as done at that lab.
   */
  externalReport?: ConsultationExternalReport | null;
}

export interface ConsultationExternalReport {
  file: File;
  testIds: string[];
  externalLabName: string;
  reportDate: string;
}

/** Sample types offered when a doctor adds a test the catalogue lacks. */
export const QUICK_LAB_TEST_SAMPLE_TYPES = [
  "Blood",
  "Serum",
  "Plasma",
  "Urine",
  "Stool",
  "Swab",
  "Other",
] as const;

export const quickLabTestSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Enter the test name")
    .max(255, "Keep the name under 255 characters"),
  sampleType: z.enum(QUICK_LAB_TEST_SAMPLE_TYPES),
  price: z.coerce
    .number({ message: "Enter a price" })
    .min(0, "Price cannot be negative"),
});

export type QuickLabTestValues = z.input<typeof quickLabTestSchema>;

/** "Vitamin B12 Level" → "VB12L"; at least two characters, at most 40. */
export function quickLabTestShortName(name: string): string {
  const words = name
    .trim()
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
  const initials = words
    // A word's digits are kept ("B12" → "B12"): they tell tests apart.
    .map((word) =>
      /\d/.test(word)
        ? `${/^\d/.test(word) ? "" : word.charAt(0)}${word.replace(/\D/g, "")}`
        : word.charAt(0),
    )
    .join("")
    .toUpperCase();
  const fallback = name.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  const short = initials.length >= 2 ? initials : fallback.slice(0, 6);
  return (short.length >= 2 ? short : `${short}X`).slice(0, 40);
}

/**
 * A test the doctor adds from the consultation because the catalogue lacks
 * it. It joins the master list with what the doctor knows (name, sample,
 * price) and safe defaults the lab completes later in the Test Catalog; one
 * result line named after the test, so results can be entered at once.
 */
export function buildQuickLabTestPayload(values: {
  name: string;
  sampleType: string;
  price: number;
}): Omit<LabTest, "id" | "createdDate"> {
  const name = values.name.trim();
  return {
    name,
    shortName: quickLabTestShortName(name),
    category: "General",
    department: "Pathology",
    sampleType: values.sampleType,
    sampleVolume: "",
    containerType: "",
    price: Number(values.price) || 0,
    cost: 0,
    tatHours: 24,
    parameters: [{ name, unit: "", refRangeMale: "", refRangeFemale: "" }],
    instructions: "Added from a consultation — complete the details in the Test Catalog.",
    isActive: true,
    isPanel: false,
    panelTests: [],
    homeCollection: false,
    fastingRequired: false,
    reportFormat: "Numeric",
  };
}

export const consultationLabOrderFormSchema = z.object({
  labOrderId: z.string().optional(),
  priority: z.enum(["Routine", "Urgent", "STAT"]).default("Routine"),
  tests: z
    .array(
      z.object({
        testId: z.string().trim().min(1, "Test is required"),
      }),
    )
    .min(1, "At least one test is required")
    .superRefine(refineUniqueLabTests),
  discount:
 z.coerce.number().min(0, "Discount must be 0 or more").default(0),
  notes: z.string().trim().optional().default(""),
  clinicalNotes: z.string().trim().optional().default(""),
});

export type ConsultationLabOrderFormValues = z.input<
  typeof consultationLabOrderFormSchema
>;

export function createEmptyConsultationLabOrderDraft(
  input?: Partial<Pick<ConsultationLabOrderDraft, "clinicalNotes" | "notes">>,
): ConsultationLabOrderDraft {
  return {
    draftId: `lab-order-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    priority: "Routine",
    tests: [],
    discount: 0,
    notes: input?.notes ?? "",
    clinicalNotes: input?.clinicalNotes ?? "",
  };
}

export function mapLabOrderToConsultationDraft(
  order: LabOrder,
): ConsultationLabOrderDraft {
  return {
    draftId: order.id,
    labOrderId: order.id,
    status: order.status,
    priority: order.priority,
    tests: order.tests.map((test) => ({
      testId: test.testId,
      testName: test.testName,
      shortName: test.shortName,
      price: Number(test.price ?? 0),
    })),
    discount: Number(order.discount ?? 0),
    notes: order.notes ?? "",
    clinicalNotes: order.clinicalNotes ?? "",
    reportFileUrl: order.reportFileUrl ?? null,
    reportFileName: order.reportFileName ?? null,
    externalReport: null,
  };
}

/** The lab has issued this order's report: its tests can no longer change. */
export const LAB_ORDER_REPORTED_STATUSES = [
  "Completed",
  "Report Ready",
  "Report Sent",
  "Delivered",
] as const;

export function isLabOrderReported(status: string | null | undefined): boolean {
  return (LAB_ORDER_REPORTED_STATUSES as readonly string[]).includes(status ?? "");
}

/**
 * A consultation's lab orders, split for the screen: the one still open is
 * edited; the reported ones stay as they were, shown beside it. A retest or
 * an extra test after the report is a new order on the same patient record.
 */
export function splitConsultationLabOrders(orders: LabOrder[]): {
  open: LabOrder | null;
  reported: LabOrder[];
} {
  const live = orders.filter((order) => order.status !== "Cancelled");
  return {
    open: live.find((order) => !isLabOrderReported(order.status)) ?? null,
    reported: live.filter((order) => isLabOrderReported(order.status)),
  };
}

/** The last time the patient had a test, for ordering it again. */
export interface PreviousLabTest {
  orderId: string;
  orderDate: string;
  status: string;
  /** What came of it: the values, an outside report, or what it waits on. */
  summary: string;
}

function summariseLabTest(test: LabOrder["tests"][number]): string {
  const results = test.results ?? [];
  if (results.length > 0) {
    const shown = results
      .slice(0, 3)
      .map((line) => [line.paramName, line.value, line.unit].filter(Boolean).join(" "))
      .join(", ");
    const more = results.length > 3 ? ` +${results.length - 3} more` : "";
    return `${shown}${more}${test.verifiedAt ? "" : " (not yet verified)"}`;
  }
  if (test.source === "EXTERNAL") {
    return `Outside lab report${test.externalLabName ? ` · ${test.externalLabName}` : ""}`;
  }
  return `Awaiting results · ${test.status}`;
}

/**
 * Each test's latest run in the patient's earlier orders (cancelled ones and
 * the order being edited left out), so a test done before can be ordered as
 * a retest with what came of it last time beside it.
 */
export function buildPreviousLabTests(
  orders: LabOrder[],
  excludeOrderId?: string,
  /** The consultation's date: orders after it are not "previous". */
  upTo?: string,
): Map<string, PreviousLabTest> {
  const previous = new Map<string, PreviousLabTest>();
  const newestFirst = orders
    .filter(
      (order) =>
        order.status !== "Cancelled" &&
        order.id !== excludeOrderId &&
        (!upTo || String(order.orderDate ?? "").slice(0, 10) <= upTo),
    )
    .slice()
    .sort((left, right) => right.orderDate.localeCompare(left.orderDate));
  for (const order of newestFirst) {
    for (const test of order.tests) {
      if (!previous.has(test.testId)) {
        previous.set(test.testId, {
          orderId: order.id,
          orderDate: order.orderDate,
          status: order.status,
          summary: summariseLabTest(test),
        });
      }
    }
  }
  return previous;
}

export function mapSelectedLabTestsToDraftTests(
  values: ConsultationLabOrderFormValues,
  testsCatalog: LabTest[],
): ConsultationLabOrderDraftTest[] {
  const seen = new Set<string>();
  return values.tests
    .map((item) => item.testId.trim())
    .filter((testId) => {
      if (!testId || seen.has(testId)) {
        return false;
      }
      seen.add(testId);
      return true;
    })
    .map((testId) => {
      const test = testsCatalog.find((item) => item.id === testId);
      return {
        testId,
        testName: test?.name ?? testId,
        shortName: test?.shortName,
        price: Number(test?.price ?? 0),
        sampleType: test?.sampleType,
        fastingRequired: test?.fastingRequired,
      };
    });
}

export function buildConsultationLabOrderPayload(
  draft: ConsultationLabOrderDraft | null,
  input: {
    patientId: string;
    doctorId: string;
    consultationId: string;
    orderDate: string;
  },
) {
  if (!draft || draft.tests.length === 0) {
    return null;
  }

  return {
    patientId: input.patientId,
    doctorId: input.doctorId,
    consultationId: input.consultationId,
    orderDate: input.orderDate,
    priority: draft.priority,
    tests: draft.tests.map((test) => ({ testId: test.testId })),
    discount: Number(draft.discount ?? 0),
    notes: draft.notes.trim(),
    clinicalNotes: draft.clinicalNotes.trim(),
  };
}

export function getConsultationLabOrderSubtotal(
  draft: ConsultationLabOrderDraft | null,
) {
  return (draft?.tests ?? []).reduce(
    (sum, test) => sum + Number(test.price ?? 0),
    0,
  );
}
