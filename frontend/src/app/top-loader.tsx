"use client";

import NextTopLoader, { useTopLoader } from "nextjs-toploader";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect } from "react";

function TopLoaderController() {
  const loader = useTopLoader();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  useEffect(() => {
    const originalPushState = window.history.pushState;
    const originalReplaceState = window.history.replaceState;
    type HistoryArgs = Parameters<History["pushState"]>;

    const start = () => {
      loader.start();
    };

    window.history.pushState = new Proxy(originalPushState, {
      apply(target, thisArg, argArray: HistoryArgs) {
        start();
        return target.apply(thisArg, argArray);
      },
    });

    window.history.replaceState = new Proxy(originalReplaceState, {
      apply(target, thisArg, argArray: HistoryArgs) {
        start();
        return target.apply(thisArg, argArray);
      },
    });

    return () => {
      window.history.pushState = originalPushState;
      window.history.replaceState = originalReplaceState;
    };
  }, [loader]);

  useEffect(() => {
    loader.done();
  }, [loader, pathname, searchParams]);

  return null;
}

export default function AppTopLoader() {
  return (
    <>
      <NextTopLoader
        color="var(--brand-primary, #2596be)"
        height={4}
        showSpinner={false}
        crawlSpeed={120}
      />
      <Suspense fallback={null}>
        <TopLoaderController />
      </Suspense>
    </>
  );
}
