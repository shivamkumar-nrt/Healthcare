import { normalizeAssetUrl } from "@/lib/asset-url";
import { buildClientApiUrl, clientApi } from "@/lib/client-api";

export interface PatientEducationTemplate {
  id: string;
  name: string;
  category: "anatomy" | "scan";
  url: string;
  thumbnailUrl: string;
  fileId: string;
}

export interface PatientDocument {
  id: string;
  patientId: string;
  appointmentId: string | null;
  documentType: string;
  title: string;
  fileUrl: string;
  mimeType: string;
  fileSize: number;
  source: string;
  canvasDataAvailable: boolean;
  canvasData?: PatientEducationCanvasData | null;
  /** External lab report: the outside lab, its date, the order it fed. */
  externalLabName?: string | null;
  reportDate?: string | null;
  labOrderId?: string | null;
  /** What AI read from an outside lab report — unverified until the lab verifies it. */
  aiExtraction?: {
    source: string;
    tests: Array<{
      testId: string;
      testName: string;
      results: Array<{ paramName: string; value: string }>;
    }>;
  } | null;
  createdAt: string;
}

export type PatientEducationCanvasObject =
  | {
      type: "stroke";
      tool: "pen" | "highlighter" | "eraser";
      color: string;
      size: number;
      points: Array<{ x: number; y: number }>;
    }
  | {
      type: "arrow";
      color: string;
      size: number;
      start: { x: number; y: number };
      end: { x: number; y: number };
    }
  | {
      type: "text";
      color: string;
      size: number;
      text: string;
      position: { x: number; y: number };
    };

export interface PatientEducationCanvasData {
  version: 1;
  width: number;
  height: number;
  background: {
    id: string | null;
    name: string | null;
    url: string | null;
    category: "anatomy" | "scan" | "uploaded" | null;
    fileId?: string | null;
  };
  objects: PatientEducationCanvasObject[];
}

interface ApiEnvelope<T> {
  data: T;
}

const mapTemplate = (
  template: PatientEducationTemplate,
): PatientEducationTemplate => ({
  ...template,
  url: normalizeAssetUrl(template.url),
  thumbnailUrl: normalizeAssetUrl(template.thumbnailUrl),
});

const mapDocument = (document: PatientDocument): PatientDocument => ({
  ...document,
  fileUrl: normalizeAssetUrl(document.fileUrl),
});

export async function listPatientEducationTemplates(
  patientId: string,
): Promise<PatientEducationTemplate[]> {
  const templates = await clientApi<PatientEducationTemplate[]>(
    `/patients/${patientId}/education-templates`,
    { cache: "no-store" },
  );
  return templates.map(mapTemplate);
}

export async function listPatientDocuments(
  patientId: string,
): Promise<PatientDocument[]> {
  const documents = await clientApi<PatientDocument[]>(
    `/patients/${patientId}/documents`,
    { cache: "no-store" },
  );
  return documents.map(mapDocument);
}

export async function uploadPatientDocument(
  patientId: string,
  file: File,
  /** Name it (e.g. "Consent form") and file it under a visit; both optional. */
  options: { title?: string; appointmentId?: string } = {},
): Promise<PatientDocument> {
  const formData = new FormData();
  formData.append("file", file);
  const query = new URLSearchParams();
  if (options.title?.trim()) query.set("title", options.title.trim());
  if (options.appointmentId) query.set("appointmentId", options.appointmentId);
  const queryString = query.toString();
  const search = queryString ? `?${queryString}` : "";

  const response = await fetch(
    buildClientApiUrl(`/patients/${patientId}/documents/upload${search}`),
    {
      method: "POST",
      body: formData,
    },
  );

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.message || errorData.error || "Upload failed");
  }

  const json = (await response.json()) as ApiEnvelope<PatientDocument>;
  return mapDocument(json.data);
}

export async function savePatientEducationCanvas(input: {
  patientId: string;
  title: string;
  image: Blob;
  canvasData: PatientEducationCanvasData;
  appointmentId?: string | null;
  sourceTemplateId?: string | null;
}): Promise<PatientDocument> {
  const formData = new FormData();
  formData.append(
    "payload",
    JSON.stringify({
      title: input.title,
      appointmentId: input.appointmentId ?? null,
      sourceTemplateId: input.sourceTemplateId ?? null,
      canvasData: input.canvasData,
    }),
  );
  formData.append("file", input.image, "education-canvas.png");

  const response = await fetch(
    buildClientApiUrl(`/patients/${input.patientId}/education-canvases`),
    {
      method: "POST",
      body: formData,
    },
  );

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.message || errorData.error || "Save failed");
  }

  const json = (await response.json()) as ApiEnvelope<PatientDocument>;
  return mapDocument(json.data);
}

export async function updatePatientEducationCanvas(input: {
  patientId: string;
  documentId: string;
  title: string;
  image: Blob;
  canvasData: PatientEducationCanvasData;
  appointmentId?: string | null;
}): Promise<PatientDocument> {
  const formData = new FormData();
  formData.append(
    "payload",
    JSON.stringify({
      title: input.title,
      appointmentId: input.appointmentId ?? null,
      canvasData: input.canvasData,
    }),
  );
  formData.append("file", input.image, "education-canvas.png");

  const response = await fetch(
    buildClientApiUrl(
      `/patients/${input.patientId}/education-canvases/${input.documentId}`,
    ),
    {
      method: "PATCH",
      body: formData,
    },
  );

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.message || errorData.error || "Save failed");
  }

  const json = (await response.json()) as ApiEnvelope<PatientDocument>;
  return mapDocument(json.data);
}
