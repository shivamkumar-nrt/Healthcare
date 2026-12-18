import { NextRequest, NextResponse } from "next/server";
import { serverFetch } from "@/lib/server-api";

function isFileLikePayload(value: FormDataEntryValue | null): value is File {
  return (
    typeof value === "object" &&
    value !== null &&
    "arrayBuffer" in value &&
    typeof value.arrayBuffer === "function"
  );
}

export async function POST(request: NextRequest) {
  const incomingFormData = await request.formData();
  const file = incomingFormData.get("file");

  if (!isFileLikePayload(file)) {
    return NextResponse.json(
      {
        statusCode: 400,
        message: "No file uploaded",
        data: null,
        error: "Bad Request",
      },
      { status: 400 },
    );
  }

  const fileBuffer = Buffer.from(await file.arrayBuffer());
  const fileName = file.name?.trim() || "medicine-import-upload";
  const contentType =
    file.type?.trim() || "application/octet-stream";
  const body = new FormData();
  body.append(
    "file",
    new Blob([fileBuffer], { type: contentType }),
    fileName,
  );

  const response = await serverFetch("/pharmacy/medicines/import", {
    method: "POST",
    body,
    cache: "no-store",
  });

  const payload = await response.json().catch(() => ({
    statusCode: response.status,
    message: "Invalid response from backend",
    data: null,
    error: "Bad Gateway",
  }));

  return NextResponse.json(payload, { status: response.status });
}
