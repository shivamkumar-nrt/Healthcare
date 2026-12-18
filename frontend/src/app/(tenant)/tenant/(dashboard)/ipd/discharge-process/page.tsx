import { redirect } from "next/navigation";

/**
 * The old discharge-process screen showed sample data and is gone; bookmarks
 * to it land on the real Discharges list.
 */
export default function Page() {
  redirect("/ipd/discharges");
}
