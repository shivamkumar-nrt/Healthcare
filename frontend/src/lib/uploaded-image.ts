/**
 * Uploaded files are served at same-origin paths such as `/public/uploads/x.png`,
 * and the backend picks the tenant folder from the request host. The Next image
 * optimizer fetches those paths from inside the server without the visitor's
 * tenant host, so it gets the wrong tenant and the image breaks. Render such
 * paths unoptimized so the browser requests them directly on the tenant host.
 */
export function isSameOriginUpload(src: unknown): boolean {
  return typeof src === "string" && src.startsWith("/") && !src.startsWith("//");
}
