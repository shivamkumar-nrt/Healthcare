'use client';

import React from 'react';
import { useParams } from 'next/navigation';
import WarehouseDetail from '@/components/warehouses/WarehouseDetail';

/** One godown, opened from the Warehouses list. */
export default function WarehouseDetailPage() {
  const params = useParams<{ id: string }>();
  return <WarehouseDetail warehouseId={decodeURIComponent(params.id)} />;
}
