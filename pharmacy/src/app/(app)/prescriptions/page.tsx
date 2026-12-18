import { redirect } from 'next/navigation';

/**
 * The prescription queue lives at /rx-queue. This route existed separately with
 * the same purpose, which is one screen too many for one job - it redirects so
 * an old bookmark still lands somewhere useful.
 */
export default function PrescriptionsPage() {
  redirect('/rx-queue');
}
