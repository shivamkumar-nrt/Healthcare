"use client";

import {
  Search,
  Clock,
  TrendingUp,
  FileText,
  User,
  Package,
  CreditCard,
  Network,
  Settings,
  ArrowRight,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  MODAL_HEADER_BAND_CLASS,
  MODAL_HEADER_CLOSE_CLASS,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import navigationIndex from "@/data/navigation-index.generated.json";
import { navigationService } from "@/services/navigation.service";
import type { NavigationRouteItem } from "@/types/navigation";

interface SearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  hideSubscriptions?: boolean;
}

const iconByCategory: Record<string, LucideIcon> = {
  Dashboard: TrendingUp,
  Users: User,
  Tenants: Network,
  Plans: CreditCard,
  Subscriptions: Package,
  Settings: Settings,
  Account: User,
};

function getScopedRoutes(hideSubscriptions: boolean): NavigationRouteItem[] {
  const scope = hideSubscriptions ? "tenant" : "admin";
  return (navigationIndex as NavigationRouteItem[]).filter(
    (route) => route.scope === scope,
  );
}

export function SearchModal({
  isOpen,
  onClose,
  hideSubscriptions = false,
}: SearchModalProps) {
  const router = useRouter();
  const [searchQuery, setSearchQuery] = useState("");
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [bookmarkedIds, setBookmarkedIds] = useState<string[]>([]);

  const allRoutes = useMemo(
    () => getScopedRoutes(hideSubscriptions),
    [hideSubscriptions],
  );

  const quickLinks = useMemo(() => {
    const priority = [
      "/dashboard/overview",
      "/users",
      "/tenants",
      "/plans",
      "/subscriptions",
    ];
    const byId = new Set(bookmarkedIds);
    const bookmarked = allRoutes.filter((route) => byId.has(route.id));
    const prioritized = priority
      .map((url) => allRoutes.find((route) => route.url === url))
      .filter((route): route is NavigationRouteItem => Boolean(route));
    const combined = [...bookmarked, ...prioritized];
    const deduped = combined.filter(
      (route, index, list) =>
        list.findIndex((candidate) => candidate.id === route.id) === index,
    );
    return deduped.slice(0, 4);
  }, [allRoutes, bookmarkedIds]);

  const filteredResults = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return [];
    return allRoutes.filter((route) => {
      return (
        route.title.toLowerCase().includes(query) ||
        route.category.toLowerCase().includes(query) ||
        route.url.toLowerCase().includes(query)
      );
    });
  }, [allRoutes, searchQuery]);

  useEffect(() => {
    if (!isOpen) return;

    const load = async () => {
      const [bookmarksResult, recentSearchesResult] = await Promise.allSettled([
        navigationService.getBookmarks(),
        navigationService.getRecentSearches(),
      ]);

      if (bookmarksResult.status === "fulfilled") {
        setBookmarkedIds(bookmarksResult.value.bookmarks);
      } else {
        setBookmarkedIds([]);
      }

      if (recentSearchesResult.status === "fulfilled") {
        setRecentSearches(
          recentSearchesResult.value.recentSearches.map((entry) => entry.term),
        );
      } else {
        setRecentSearches([]);
      }
    };

    void load();
  }, [isOpen]);

  const handleClose = useCallback(() => {
    setSearchQuery("");
    onClose();
  }, [onClose]);

  const persistRecentSearch = useCallback(async (term: string) => {
    if (!term.trim()) return;
    try {
      const response = await navigationService.addRecentSearch(term);
      setRecentSearches(response.recentSearches.map((entry) => entry.term));
    } catch {
      // Keep search UX responsive even when persistence fails.
    }
  }, []);

  const handleResultClick = (url: string, termToPersist?: string) => {
    router.push(url);
    void persistRecentSearch(termToPersist ?? searchQuery.trim());
    handleClose();
  };

  const handleRecentSearchClick = (query: string) => {
    setSearchQuery(query);
    void persistRecentSearch(query);
  };

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === "k") {
        event.preventDefault();
      }
      if (event.key === "Escape" && isOpen) {
        handleClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, handleClose]);

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && handleClose()}>
      <DialogContent
        className="max-w-2xl p-0 gap-0 bg-white dark:bg-black border-gray-300 dark:border-zinc-800 overflow-hidden [&>button]:hidden text-black dark:text-white"
        onPointerDownOutside={(event) => event.preventDefault()}
      >
        <DialogTitle className="sr-only">Search</DialogTitle>
        <DialogDescription className="sr-only">
          Search for pages, features, and users in the application
        </DialogDescription>

        <div className={`m-4 mb-0 ${MODAL_HEADER_BAND_CLASS}`}>
          <h2 className="text-lg leading-tight font-semibold tracking-tight">
            Quick Search
          </h2>
          <button
            type="button"
            aria-label="Close"
            onClick={handleClose}
            className={MODAL_HEADER_CLOSE_CLASS}
          >
            <X />
          </button>
        </div>

        <div className="px-4 py-4 border-b border-gray-200 dark:border-zinc-800">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-500 dark:text-zinc-500" />
            <Input
              autoFocus
              placeholder="Search pages, features, users..."
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              className="pl-11 pr-20 h-12 text-base bg-white dark:bg-zinc-900 border-gray-300 dark:border-zinc-800 text-gray-900 dark:text-white placeholder:text-gray-500 dark:placeholder:text-zinc-500"
            />
            <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-2">
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery("")}
                  className="text-gray-500 dark:text-zinc-500 hover:text-gray-900 dark:hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
              <kbd className="hidden sm:inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-gray-600 dark:text-zinc-400 bg-gray-100 dark:bg-zinc-900 border border-gray-300 dark:border-zinc-800 rounded">
                ESC
              </kbd>
            </div>
          </div>
        </div>

        <ScrollArea className="max-h-[60vh] min-h-[300px]">
          {!searchQuery ? (
            <div className="p-4">
              <div className="mb-6">
                <div className="flex items-center gap-2 mb-3">
                  <Clock className="w-4 h-4 text-gray-500 dark:text-zinc-500" />
                  <h3 className="text-xs font-semibold text-gray-900 dark:text-white uppercase tracking-wide">
                    Recent Searches
                  </h3>
                </div>
                <div className="space-y-1">
                  {recentSearches.length === 0 ? (
                    <p className="px-3 py-2.5 text-sm text-gray-500 dark:text-zinc-500">
                      No recent searches yet
                    </p>
                  ) : (
                    recentSearches.map((recent) => (
                      <button
                        key={recent}
                        onClick={() => handleRecentSearchClick(recent)}
                        className="w-full flex items-center justify-between px-3 py-2.5 rounded-md hover:bg-gray-100 dark:hover:bg-zinc-900 transition-colors group"
                      >
                        <div className="flex items-center gap-3">
                          <Search className="w-4 h-4 text-gray-400 dark:text-zinc-600" />
                          <span className="text-sm text-gray-700 dark:text-zinc-300">
                            {recent}
                          </span>
                        </div>
                        <ArrowRight className="w-4 h-4 text-gray-400 dark:text-zinc-600 opacity-0 group-hover:opacity-100 transition-opacity" />
                      </button>
                    ))
                  )}
                </div>
              </div>

              <div>
                <div className="flex items-center gap-2 mb-3">
                  <TrendingUp className="w-4 h-4 text-gray-500 dark:text-zinc-500" />
                  <h3 className="text-xs font-semibold text-gray-900 dark:text-white uppercase tracking-wide">
                    Quick Links
                  </h3>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {quickLinks.map((route) => {
                    const Icon = iconByCategory[route.category] ?? FileText;
                    return (
                      <button
                        key={route.id}
                        onClick={() => handleResultClick(route.url, route.title)}
                        className="flex items-center gap-3 px-3 py-3 rounded-md border border-gray-200 dark:border-zinc-800 hover:border-[var(--brand-primary)] dark:hover:border-[var(--brand-primary)] hover:bg-gray-50 dark:hover:bg-zinc-900 transition-colors group"
                      >
                        <Icon className="w-4 h-4 text-gray-500 dark:text-zinc-500 group-hover:text-[var(--brand-primary)]" />
                        <span className="text-sm font-medium text-gray-900 dark:text-white truncate">
                          {route.title}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : filteredResults.length > 0 ? (
            <div className="p-2">
              <div className="px-2 py-2 mb-1">
                <p className="text-xs text-gray-500 dark:text-zinc-500">
                  {filteredResults.length} result
                  {filteredResults.length !== 1 ? "s" : ""} found
                </p>
              </div>
              <div className="space-y-1">
                {filteredResults.map((result) => {
                  const Icon = iconByCategory[result.category] ?? FileText;
                  return (
                    <button
                      key={result.id}
                      onClick={() => handleResultClick(result.url, result.title)}
                      className="w-full flex items-start gap-3 px-3 py-3 rounded-md hover:bg-gray-100 dark:hover:bg-zinc-900 transition-colors group"
                    >
                      <div className="shrink-0 w-10 h-10 rounded-md bg-gray-100 dark:bg-zinc-900 flex items-center justify-center group-hover:bg-[var(--brand-primary)]/10 transition-colors">
                        <Icon className="w-5 h-5 text-gray-600 dark:text-zinc-400 group-hover:text-[var(--brand-primary)]" />
                      </div>
                      <div className="flex-1 text-left min-w-0">
                        <div className="flex items-center gap-2 mb-1">
                          <h4 className="text-sm font-semibold text-gray-900 dark:text-white truncate">
                            {result.title}
                          </h4>
                          <Badge className="bg-gray-200 dark:bg-zinc-800 text-gray-700 dark:text-zinc-300 hover:bg-gray-200 dark:hover:bg-zinc-800 text-xs px-1.5 py-0">
                            {result.category}
                          </Badge>
                        </div>
                        <p className="text-xs text-gray-600 dark:text-zinc-400 line-clamp-1">
                          {result.url}
                        </p>
                      </div>
                      <ArrowRight className="shrink-0 w-4 h-4 text-gray-400 dark:text-zinc-600 opacity-0 group-hover:opacity-100 transition-opacity mt-3" />
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center py-16 px-4">
              <div className="w-16 h-16 rounded-full bg-gray-100 dark:bg-zinc-900 flex items-center justify-center mb-4">
                <Search className="w-8 h-8 text-gray-400 dark:text-zinc-600" />
              </div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                No results found
              </h3>
              <p className="text-sm text-gray-500 dark:text-zinc-500 text-center">
                Try searching for something else
              </p>
            </div>
          )}
        </ScrollArea>

        <div className="px-4 py-3 border-t border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
          <div className="flex items-center justify-between text-xs text-gray-500 dark:text-zinc-500">
            <div className="flex items-center gap-4">
              <div className="flex items-center gap-1.5">
                <kbd className="px-2 py-1 bg-white dark:bg-black border border-gray-300 dark:border-zinc-800 rounded text-xs">
                  Up
                </kbd>
                <kbd className="px-2 py-1 bg-white dark:bg-black border border-gray-300 dark:border-zinc-800 rounded text-xs">
                  Down
                </kbd>
                <span>Navigate</span>
              </div>
              <div className="flex items-center gap-1.5">
                <kbd className="px-2 py-1 bg-white dark:bg-black border border-gray-300 dark:border-zinc-800 rounded text-xs">
                  Enter
                </kbd>
                <span>Select</span>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <kbd className="px-2 py-1 bg-white dark:bg-black border border-gray-300 dark:border-zinc-800 rounded text-xs">
                ESC
              </kbd>
              <span>Close</span>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
