import { revalidatePath, revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { serverFetch } from "@/lib/server-api";
import {
  CMS_LANDING_CACHE_TAG,
  CMS_NAVIGATION_CACHE_TAG,
  CMS_PAGES_CACHE_TAG,
} from "@/services/clinic-public.server";

export async function POST() {
  const session = await serverFetch("/auth/me", { cache: "no-store" });
  if (!session.ok) {
    return NextResponse.json(
      {
        statusCode: 401,
        message: "Unauthorized",
        data: null,
        error: "UNAUTHORIZED",
      },
      { status: 401 },
    );
  }

  revalidateTag(CMS_LANDING_CACHE_TAG, "max");
  revalidateTag(CMS_NAVIGATION_CACHE_TAG, "max");
  revalidateTag(CMS_PAGES_CACHE_TAG, "max");
  revalidatePath("/");
  revalidatePath("/admin/cms/pages");
  revalidatePath("/tenant/cms/landing-page");

  return NextResponse.json({
    statusCode: 200,
    message: "CMS cache revalidated successfully",
    data: { revalidated: true },
    error: null,
  });
}
