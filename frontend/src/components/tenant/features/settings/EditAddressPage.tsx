"use client";

import { useParams } from "next/navigation";
import { BranchFormPage } from "./BranchFormPage";

/** See `ViewAddressPage` — `id` comes from the modal host, the route otherwise. */
export function EditAddressPage({ id }: { id?: string } = {}) {
  const params = useParams<{ id: string }>();
  const routeId = Array.isArray(params?.id) ? params.id[0] : params?.id;

  return <BranchFormPage branchId={id ?? routeId} />;
}
