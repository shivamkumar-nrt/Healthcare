'use client';

import React from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { withBasePath } from '@/lib/basePath';
import { useRBAC } from '@/lib/rbacStore';
import { ToastProvider } from '@/lib/toast';
import Sidebar from './Sidebar';
import TwachaTopNav from './TwachaTopNav';

export default function AppContentWrapper({ children }: { children: React.ReactNode }) {
  const {
    isSidebarCollapsed,
    isSessionLoading,
    sessionError,
    currentUser,
    hasSlug,
    hasCounter,
    usesCounters,
    clinicBranches,
    activeClinicBranch,
  } = useRBAC();
  // Only roles that work at a counter need one; an accountant reading the
  // books works by branch and is never stopped here.
  const worksAtCounter =
    hasSlug('tenant:pharmacy.dispensing:issue') || hasSlug('tenant:pharmacy:multi-location');
  const blocker = !activeClinicBranch
    ? {
        title: 'You are not assigned to a branch',
        body: 'Pharmacy work happens inside a clinic branch. Ask an admin to add you to one in Team › Staff, then reload.',
      }
    : worksAtCounter && usesCounters && !hasCounter
      ? {
          title: `No pharmacy counter in ${activeClinicBranch.name}`,
          body:
            clinicBranches.length > 1
              ? 'Pick another branch in the sidebar, or ask an admin to add a pharmacy to this one.'
              : 'Ask an admin to add a pharmacy counter to this branch.',
        }
      : null;

  if (isSessionLoading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 text-muted-foreground">
        <Loader2 className="w-8 h-8 animate-spin text-primary-emphasis" />
        <p className="text-xs tabular-nums tracking-widest">Loading pharmacy session…</p>
      </div>
    );
  }

  if (sessionError || !currentUser) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="max-w-md w-full space-y-4 rounded-sm border border-danger/40 bg-danger/10 p-6 text-center">
          <AlertTriangle className="w-10 h-10 text-danger-emphasis mx-auto" />
          <h1 className="font-display text-lg font-medium text-foreground">Pharmacy session unavailable</h1>
          <p className="text-xs text-danger-emphasis">
            {sessionError ?? 'Your session could not be verified.'}
          </p>
          <div className="flex gap-2 justify-center">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-sm bg-card border border-border text-xs font-bold text-foreground hover:border-primary"
            >
              Retry
            </button>
            <a
              href={withBasePath('/login')}
              className="rd-btn px-4 py-2 rounded-sm bg-primary text-primary-foreground text-xs font-black hover:bg-primary"
            >
              Sign in again
            </a>
          </div>
        </div>
      </div>
    );
  }

  return (
    <ToastProvider>
      <Sidebar />
      <TwachaTopNav />
      <main
        className={`rd-page ${
          isSidebarCollapsed ? 'ml-16' : 'ml-56'
        } pt-[4.5rem] px-4 pb-6 sm:px-6 lg:px-8 min-h-screen transition-[margin] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]`}
      >
        {blocker ? (
          <div className="max-w-lg mx-auto mt-10 rounded-sm border border-warning/40 bg-warning/10 p-6 text-center space-y-2">
            <AlertTriangle className="w-8 h-8 text-warning-emphasis mx-auto" />
            <h1 className="font-display text-base font-medium text-foreground">{blocker.title}</h1>
            <p className="text-xs text-muted-foreground">{blocker.body}</p>
          </div>
        ) : (
          children
        )}
      </main>
    </ToastProvider>
  );
}
