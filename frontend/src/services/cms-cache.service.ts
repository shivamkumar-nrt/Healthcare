export async function revalidateCmsFrontendCache(): Promise<void> {
  try {
    await fetch("/api/revalidate/cms", {
      method: "POST",
      cache: "no-store",
    });
  } catch {
    // Timed ISR revalidation remains the fallback if the explicit refresh fails.
  }
}
