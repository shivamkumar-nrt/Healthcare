'use client';

import React from 'react';
import { useParams } from 'next/navigation';
import GodownBatchHistory from '@/components/warehouses/GodownBatchHistory';

/** One batch's passbook at a godown, opened from the godown's inventory. */
export default function GodownBatchHistoryPage() {
  const params = useParams<{ id: string; batchId: string }>();
  return (
    <GodownBatchHistory
      warehouseId={decodeURIComponent(params.id)}
      batchId={decodeURIComponent(params.batchId)}
    />
  );
}
