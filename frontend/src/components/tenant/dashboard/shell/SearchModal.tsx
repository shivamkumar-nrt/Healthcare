"use client";

import {
  Search,
  Clock,
  TrendingUp,
  FileText,
  User,
  Package,
  CreditCard,
  Settings,
  ArrowRight,
  X,
  Stethoscope,
  Calendar,
  Users,
  Building2,
  TestTube2,
  HeartPulse,
  PhoneCall,
  Loader2,
  Mic,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  MODAL_HEADER_BAND_CLASS,
  MODAL_HEADER_CLOSE_CLASS,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useState, useEffect, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import navigationIndex from "@/data/navigation-index.generated.json";
import { useAuth } from "@/contexts/AuthContext";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { usePatientDetailModal } from "@/components/tenant/features/patients/patient-detail-modal-context";
import { navigationService } from "@/services/navigation.service";
import {
  searchTenantData,
  GLOBAL_SEARCH_MIN_QUERY_LENGTH,
  type GlobalSearchGroupResult,
  type GlobalSearchHit,
} from "@/services/global-search.service";
import {
  aiSearchService,
  createSpeechRecognition,
  looksLikeQuestion,
  readSpeechTranscript,
  type AiSearchAnswer,
  type AiSearchResultRow,
} from "@/services/ai-search.service";
import { canAccessTenantPath } from "@/lib/tenant-permissions";
import type { NavigationRouteItem } from "@/types/navigation";
import { nextSearchIndex } from "./search-modal-nav";

interface SearchModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type SearchResult = {
  route: NavigationRouteItem;
  icon: LucideIcon;
};

const iconByCategory: Record<string, LucideIcon> = {
  Account: User,
  Administration: Settings,
  Audit: FileText,
  Billing: CreditCard,
  Branches: Building2,
  "Call Center": PhoneCall,
  Communications: FileText,
  Consultations: Stethoscope,
  Dashboard: TrendingUp,
  Doctors: Stethoscope,
  Insurance: FileText,
  Ipd: HeartPulse,
  Lab: TestTube2,
  Media: FileText,
  "Medical Masters": FileText,
  Opd: Calendar,
  Patient: User,
  Patients: Users,
  Pharmacy: Package,
  Procedures: HeartPulse,
  Reports: TrendingUp,
  Services: Settings,
  Settings: Settings,
  Subscription: CreditCard,
  Support: FileText,
  Team: Users,
};

const tenantRoutes = (navigationIndex as NavigationRouteItem[]).filter(
  (route) => route.scope === "tenant",
);

const iconByDataGroup: Record<string, LucideIcon> = {
  patients: Users,
  appointments: Calendar,
  invoices: CreditCard,
  medicines: Package,
  staff: Stethoscope,
};

// A row lights the same way under the mouse and under the arrow keys.
const ROW_STATE_CLASS =
  "hover:bg-gray-100 dark:hover:bg-zinc-900 data-[active=true]:bg-gray-100 dark:data-[active=true]:bg-zinc-900 transition-colors";
const ARROW_STATE_CLASS =
  "opacity-0 group-hover:opacity-100 group-data-[active=true]:opacity-100 transition-opacity";

function routeIcon(route: NavigationRouteItem): LucideIcon {
  return iconByCategory[route.category] ?? FileText;
}

export function SearchModal({ isOpen, onClose }: SearchModalProps) {
  const router = useRouter();
  const { permissionSlugs, planFeatureSlugs, navigationManifest } = useAuth();
  const { openPatientDetail } = usePatientDetailModal();
  const [searchQuery, setSearchQuery] = useState("");
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [bookmarkedIds, setBookmarkedIds] = useState<string[]>([]);
  const [dataGroups, setDataGroups] = useState<GlobalSearchGroupResult[]>([]);
  const [isSearchingData, setIsSearchingData] = useState(false);
  const debouncedQuery = useDebouncedValue(searchQuery, 300);
  const dataSearchSeq = useRef(0);
  // Ask mode. Deliberately not fired on every keystroke: it runs when the text
  // reads as a question and the person commits with Enter, so the palette stays
  // instant for the "type a name" case that is most of its use.
  const [aiAnswer, setAiAnswer] = useState<AiSearchAnswer | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [isAsking, setIsAsking] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const recognitionRef = useRef<ReturnType<typeof createSpeechRecognition>>(null);
  const canAsk = looksLikeQuestion(searchQuery);
  // The row picked with the arrow keys; -1 when none is.
  const [activeIndex, setActiveIndex] = useState(-1);
  const listRef = useRef<HTMLDivElement>(null);
  // Only offered to people who can actually open it — the same check the route
  // guard runs, so the button never leads to a bounce.
  const canOpenAiReport = useMemo(
    () =>
      canAccessTenantPath(
        navigationManifest,
        "/reports/ai",
        permissionSlugs,
        planFeatureSlugs,
      ),
    [navigationManifest, permissionSlugs, planFeatureSlugs],
  );

  const quickLinks = useMemo(() => {
    const priority = [
      "/dashboard/overview",
      "/opd/appointments",
      "/patients/all-patients",
      "/billing/invoices",
      "/pharmacy/medicines",
      "/lab/orders",
    ];
    const bookmarked = tenantRoutes.filter((route) =>
      bookmarkedIds.includes(route.id),
    );
    const prioritized = priority
      .map((url) => tenantRoutes.find((route) => route.url === url))
      .filter((route): route is NavigationRouteItem => Boolean(route));
    return [...bookmarked, ...prioritized]
      .filter(
        (route, index, list) =>
          list.findIndex((candidate) => candidate.id === route.id) === index,
      )
      .slice(0, 4);
  }, [bookmarkedIds]);

  const filteredResults: SearchResult[] = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return [];
    return tenantRoutes
      .filter(
        (route) =>
          route.title.toLowerCase().includes(query) ||
          route.category.toLowerCase().includes(query) ||
          route.url.toLowerCase().includes(query),
      )
      .map((route) => ({ route, icon: routeIcon(route) }));
  }, [searchQuery]);

  // Records the same search across every module the user can reach, so a
  // patient/invoice hit opens its record directly instead of only its module.
  useEffect(() => {
    const query = debouncedQuery.trim();
    // Taken before the short-query return so a response still in flight cannot
    // refill results the user has just cleared.
    const seq = ++dataSearchSeq.current;
    if (!isOpen || query.length < GLOBAL_SEARCH_MIN_QUERY_LENGTH) {
      setDataGroups([]);
      setIsSearchingData(false);
      return;
    }

    setIsSearchingData(true);
    void searchTenantData({
      access: navigationManifest,
      query,
      permissionSlugs,
      planFeatureSlugs,
    })
      .then((groups) => {
        if (seq === dataSearchSeq.current) setDataGroups(groups);
      })
      .catch(() => {
        if (seq === dataSearchSeq.current) setDataGroups([]);
      })
      .finally(() => {
        if (seq === dataSearchSeq.current) setIsSearchingData(false);
      });
  }, [
    isOpen,
    debouncedQuery,
    navigationManifest,
    permissionSlugs,
    planFeatureSlugs,
  ]);

  const dataResultCount = useMemo(
    () => dataGroups.reduce((total, group) => total + group.hits.length, 0),
    [dataGroups],
  );

  const handleResultClick = (route: NavigationRouteItem) => {
    void navigationService.addRecentSearch(route.title).catch(() => undefined);
    router.push(route.url);
    onClose();
    setSearchQuery("");
  };

  const handleDataResultClick = (hit: GlobalSearchHit) => {
    void navigationService.addRecentSearch(hit.title).catch(() => undefined);
    onClose();
    setSearchQuery("");
    // A patient record opens over the current screen; everything else routes.
    if (hit.group === "patients") {
      openPatientDetail(hit.id, hit.title);
      return;
    }
    router.push(hit.url);
  };

  const handleRecentSearchClick = (query: string) => {
    setSearchQuery(query);
  };

  const askAi = async (question: string) => {
    const trimmed = question.trim();
    if (!trimmed || isAsking) {
      return;
    }
    setIsAsking(true);
    setAiError(null);
    setAiAnswer(null);
    try {
      const answer = await aiSearchService.ask(trimmed);
      setAiAnswer(answer);
      void navigationService.addRecentSearch(trimmed).catch(() => undefined);
    } catch (error) {
      setAiError(
        error instanceof Error
          ? error.message
          : "Could not answer that just now",
      );
    } finally {
      setIsAsking(false);
    }
  };

  const handleAiResultClick = (row: AiSearchResultRow) => {
    onClose();
    setSearchQuery("");
    if (row.group === "patients") {
      openPatientDetail(row.id, row.title);
      return;
    }
    router.push(row.url);
  };

  const toggleDictation = () => {
    if (isListening) {
      recognitionRef.current?.stop();
      return;
    }

    const recognition = createSpeechRecognition();
    if (!recognition) {
      setAiError("This browser cannot listen — type the question instead.");
      return;
    }

    recognitionRef.current = recognition;
    recognition.onresult = (event) => {
      const transcript = readSpeechTranscript(event);
      if (transcript) {
        setSearchQuery(transcript);
      }
    };
    recognition.onerror = () => setIsListening(false);
    recognition.onend = () => setIsListening(false);
    setIsListening(true);
    recognition.start();
  };

  // A new query invalidates the previous answer — leaving it up would attach
  // last question's numbers to this question's text.
  useEffect(() => {
    setAiAnswer(null);
    setAiError(null);
  }, [searchQuery]);

  useEffect(() => {
    if (!isOpen) {
      recognitionRef.current?.stop();
      setAiAnswer(null);
      setAiError(null);
    }
  }, [isOpen]);

  // Reset search when modal closes
  useEffect(() => {
    if (!isOpen) {
      setSearchQuery("");
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const loadNavigationState = async () => {
      const [bookmarksResult, searchesResult] = await Promise.allSettled([
        navigationService.getBookmarks(),
        navigationService.getRecentSearches(),
      ]);

      setBookmarkedIds(
        bookmarksResult.status === "fulfilled"
          ? bookmarksResult.value.bookmarks
          : [],
      );
      setRecentSearches(
        searchesResult.status === "fulfilled"
          ? searchesResult.value.recentSearches.map((entry) => entry.term)
          : [],
      );
    };

    void loadNavigationState();
  }, [isOpen]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Cmd/Ctrl + K to open search
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        if (!isOpen) {
          // Would need to be handled by parent
        }
      }
      // ESC to close
      if (e.key === "Escape" && isOpen) {
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  const recentList = recentSearches.length
    ? recentSearches
    : ["Patients", "Appointments", "Invoices", "Medicines"];

  // Every row on screen, in the order it is drawn, for the arrow keys.
  const navItems: { key: string; select: () => void }[] = !searchQuery
    ? [
        ...recentList.map((search, index) => ({
          key: `recent-${index}`,
          select: () => handleRecentSearchClick(search),
        })),
        ...quickLinks.map((route) => ({
          key: `quick-${route.id}`,
          select: () => handleResultClick(route),
        })),
      ]
    : [
        ...(isAsking || aiError ? [] : (aiAnswer?.results ?? [])).map(
          (row) => ({
            key: `ai-${row.group}-${row.id}`,
            select: () => handleAiResultClick(row),
          }),
        ),
        ...dataGroups.flatMap((group) =>
          group.hits.map((hit) => ({
            key: `data-${group.key}-${hit.id}`,
            select: () => handleDataResultClick(hit),
          })),
        ),
        ...filteredResults.map(({ route }) => ({
          key: `page-${route.id}`,
          select: () => handleResultClick(route),
        })),
      ];
  const navKeys = navItems.map((item) => item.key).join("|");
  const activeKey = navItems[activeIndex]?.key ?? null;
  // Props that put a row in the arrow-key order and light it when picked.
  const navProps = (key: string) => ({
    "data-search-key": key,
    "data-active": key === activeKey ? "true" : undefined,
  });

  // A different list on screen starts the arrows from the top again.
  useEffect(() => {
    setActiveIndex(-1);
  }, [navKeys, isOpen]);

  // Keep the picked row in view as the arrows move past the fold.
  useEffect(() => {
    if (!activeKey) return;
    listRef.current
      ?.querySelector<HTMLElement>(
        `[data-search-key="${CSS.escape(activeKey)}"]`,
      )
      ?.scrollIntoView({ block: "nearest" });
  }, [activeKey]);

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-2xl p-0 gap-0 flex flex-col max-h-[calc(100dvh-2rem)] bg-white dark:bg-black border-gray-300 dark:border-zinc-800 overflow-hidden [&>button]:hidden" onPointerDownOutside={(e) => e.preventDefault()}>
        <DialogTitle className="sr-only">Search</DialogTitle>
        <DialogDescription className="sr-only">
          Search for pages, features, and users in the application
        </DialogDescription>
        
        {/* Header with Close Button */}
        <div className={`m-4 mb-0 shrink-0 ${MODAL_HEADER_BAND_CLASS}`}>
          <h2 className="text-lg leading-tight font-semibold tracking-tight">Quick Search</h2>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className={MODAL_HEADER_CLOSE_CLASS}
          >
            <X />
          </button>
        </div>

        {/* Search Input Section */}
        <div className="shrink-0 px-4 py-4 border-b border-gray-200 dark:border-zinc-800">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-500 dark:text-zinc-500" />
            <Input
              autoFocus
              placeholder="Search, or ask — “aaj kitne appointments hain?”"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  event.preventDefault();
                  setActiveIndex((current) =>
                    nextSearchIndex(
                      current,
                      navItems.length,
                      event.key === "ArrowDown" ? "down" : "up",
                    ),
                  );
                  return;
                }
                if (event.key !== "Enter") return;
                // A row picked with the arrows wins; otherwise a question is
                // asked, and plain text opens the first hit.
                if (navItems[activeIndex]) {
                  event.preventDefault();
                  navItems[activeIndex].select();
                } else if (canAsk) {
                  event.preventDefault();
                  void askAi(searchQuery);
                } else if (searchQuery.trim() && navItems[0]) {
                  event.preventDefault();
                  navItems[0].select();
                }
              }}
              role="combobox"
              aria-expanded
              aria-controls="quick-search-list"
              aria-activedescendant={
                activeKey ? `quick-search-${activeKey}` : undefined
              }
              className="pl-11 pr-32 h-12 text-base bg-white dark:bg-zinc-900 border-gray-300 dark:border-zinc-800 text-gray-900 dark:text-white placeholder:text-gray-500 dark:placeholder:text-zinc-500 focus-visible:ring-[var(--brand-primary)]"
            />
            <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-2">
              <button
                type="button"
                onClick={toggleDictation}
                aria-label={isListening ? "Stop listening" : "Ask by voice"}
                title={isListening ? "Stop listening" : "Ask by voice"}
                className={`rounded p-1 ${
                  isListening
                    ? "text-red-600 animate-pulse"
                    : "text-gray-500 dark:text-zinc-500 hover:text-gray-900 dark:hover:text-white"
                }`}
              >
                <Mic className="w-4 h-4" />
              </button>
              {canAsk && (
                <button
                  type="button"
                  onClick={() => void askAi(searchQuery)}
                  disabled={isAsking}
                  className="hidden sm:inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-white disabled:opacity-60"
                  style={{ backgroundColor: "var(--brand-primary)" }}
                >
                  {isAsking ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Sparkles className="w-3 h-3" />
                  )}
                  Ask
                </button>
              )}
              {searchQuery && (
                <button
                  type="button"
                  aria-label="Clear search"
                  title="Clear search"
                  onClick={() => setSearchQuery("")}
                  className="text-gray-500 dark:text-zinc-500 hover:text-gray-900 dark:hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Results Section */}
        {/* Only this part scrolls; the header, input and footer stay put
            however short the screen is. */}
        <div
          ref={listRef}
          id="quick-search-list"
          role="listbox"
          className="min-h-[min(300px,30dvh)] max-h-[60vh] overflow-y-auto overscroll-contain"
        >
          {/* The answer sits above the keyword hits, not instead of them: the
              question may have been a name all along, and the palette's own
              results stay one glance away. */}
          {(isAsking || aiAnswer || aiError) && (
            <div className="border-b border-gray-200 dark:border-zinc-800 bg-[var(--brand-primary)]/[0.04] px-4 py-3">
              <div className="flex items-start gap-2">
                <Sparkles
                  className="mt-0.5 h-4 w-4 shrink-0"
                  style={{ color: "var(--brand-primary)" }}
                />
                <div className="min-w-0 flex-1">
                  {isAsking ? (
                    <p className="flex items-center gap-2 text-sm text-gray-600 dark:text-zinc-400">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Looking it up...
                    </p>
                  ) : aiError ? (
                    <p className="text-sm text-red-600 dark:text-red-400">
                      {aiError}
                    </p>
                  ) : (
                    <>
                      <p className="whitespace-pre-wrap text-sm text-gray-900 dark:text-white">
                        {aiAnswer?.answer}
                      </p>
                      {aiAnswer?.results?.length ? (
                        <div className="mt-2 space-y-1">
                          {aiAnswer.results.map((row) => (
                            <button
                              key={`${row.group}-${row.id}`}
                              type="button"
                              id={`quick-search-ai-${row.group}-${row.id}`}
                              role="option"
                              aria-selected={
                                activeKey === `ai-${row.group}-${row.id}`
                              }
                              {...navProps(`ai-${row.group}-${row.id}`)}
                              onClick={() => handleAiResultClick(row)}
                              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-white dark:hover:bg-zinc-900 data-[active=true]:bg-white dark:data-[active=true]:bg-zinc-900"
                            >
                              <ArrowRight className="h-3.5 w-3.5 shrink-0 text-gray-400" />
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm text-gray-900 dark:text-white">
                                  {row.title}
                                </span>
                                <span className="block truncate text-xs text-gray-500 dark:text-zinc-400">
                                  {row.subtitle}
                                </span>
                              </span>
                              {row.badge ? (
                                <Badge
                                  variant="outline"
                                  className="shrink-0 text-[0.625rem]"
                                >
                                  {row.badge}
                                </Badge>
                              ) : null}
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </>
                  )}
                </div>
              </div>
            </div>
          )}
          {!searchQuery ? (
            // Recent Searches & Quick Links
            <div className="p-4">
              {/* Recent Searches */}
              <div className="mb-6">
                <div className="flex items-center gap-2 mb-3">
                  <Clock className="w-4 h-4 text-gray-500 dark:text-zinc-500" />
                  <h3 className="text-xs font-semibold text-gray-900 dark:text-white uppercase tracking-wide">
                    Recent Searches
                  </h3>
                </div>
                <div className="space-y-1">
                  {recentList.map((search, index) => (
                    <button
                      key={`recent-${index}`}
                      type="button"
                      id={`quick-search-recent-${index}`}
                      role="option"
                      aria-selected={activeKey === `recent-${index}`}
                      {...navProps(`recent-${index}`)}
                      onClick={() => handleRecentSearchClick(search)}
                      className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-md text-left ${ROW_STATE_CLASS} group`}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <Search className="w-4 h-4 shrink-0 text-gray-400 dark:text-zinc-600" />
                        <span className="truncate text-sm text-gray-700 dark:text-zinc-300">
                          {search}
                        </span>
                      </div>
                      <ArrowRight className={`w-4 h-4 shrink-0 text-gray-400 dark:text-zinc-600 ${ARROW_STATE_CLASS}`} />
                    </button>
                  ))}
                </div>
              </div>

              {/* Quick Links */}
              <div>
                <div className="flex items-center gap-2 mb-3">
                  <TrendingUp className="w-4 h-4 text-gray-500 dark:text-zinc-500" />
                  <h3 className="text-xs font-semibold text-gray-900 dark:text-white uppercase tracking-wide">
                    Quick Links
                  </h3>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {quickLinks.map((route) => {
                    const Icon = routeIcon(route);
                    return (
                      <button
                        key={route.id}
                        type="button"
                        id={`quick-search-quick-${route.id}`}
                        role="option"
                        aria-selected={activeKey === `quick-${route.id}`}
                        {...navProps(`quick-${route.id}`)}
                        onClick={() => handleResultClick(route)}
                        title={route.title}
                        className="min-w-0 flex items-center gap-3 px-3 py-3 rounded-md border border-gray-200 dark:border-zinc-800 text-left hover:border-[var(--brand-primary)] dark:hover:border-[var(--brand-primary)] hover:bg-gray-50 dark:hover:bg-zinc-900 data-[active=true]:border-[var(--brand-primary)] data-[active=true]:bg-gray-50 dark:data-[active=true]:bg-zinc-900 transition-colors group"
                      >
                        <Icon className="w-4 h-4 shrink-0 text-gray-500 dark:text-zinc-500 group-hover:text-[var(--brand-primary)] group-data-[active=true]:text-[var(--brand-primary)]" />
                        <span className="truncate text-sm font-medium text-gray-900 dark:text-white">
                          {route.title}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : filteredResults.length > 0 || dataResultCount > 0 ? (
            // Search Results — pages first, then live records per module
            <div className="p-2">
              <div className="flex items-center justify-between px-2 py-2 mb-1">
                <p className="text-xs text-gray-500 dark:text-zinc-500">
                  {filteredResults.length + dataResultCount} result
                  {filteredResults.length + dataResultCount !== 1 ? "s" : ""} found
                </p>
                {isSearchingData ? (
                  <p className="text-xs text-gray-500 dark:text-zinc-500">
                    Searching records...
                  </p>
                ) : null}
              </div>

              {dataGroups.map((group) => {
                const Icon = iconByDataGroup[group.key] ?? FileText;
                return (
                  <div key={group.key} className="mb-2">
                    <p className="px-2 py-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-zinc-500">
                      {group.label}
                    </p>
                    <div className="space-y-1">
                      {group.hits.map((hit) => (
                        <button
                          key={`${group.key}-${hit.id}`}
                          type="button"
                          id={`quick-search-data-${group.key}-${hit.id}`}
                          role="option"
                          aria-selected={
                            activeKey === `data-${group.key}-${hit.id}`
                          }
                          {...navProps(`data-${group.key}-${hit.id}`)}
                          onClick={() => handleDataResultClick(hit)}
                          className={`w-full flex items-start gap-3 px-3 py-3 rounded-md text-left ${ROW_STATE_CLASS} group`}
                        >
                          {hit.imageUrl ? (
                            // A person with a photo shows it; the group icon
                            // stays underneath while it loads or if it fails.
                            <Avatar className="flex-shrink-0 w-10 h-10 rounded-md">
                              <AvatarImage
                                src={hit.imageUrl}
                                alt={hit.title}
                                className="object-cover"
                              />
                              <AvatarFallback className="rounded-md bg-gray-100 dark:bg-zinc-900 group-hover:bg-[var(--brand-primary)]/10 group-data-[active=true]:bg-[var(--brand-primary)]/10 transition-colors">
                                <Icon className="w-5 h-5 text-gray-600 dark:text-zinc-400 group-hover:text-[var(--brand-primary)]" />
                              </AvatarFallback>
                            </Avatar>
                          ) : (
                            <div className="flex-shrink-0 w-10 h-10 rounded-md bg-gray-100 dark:bg-zinc-900 flex items-center justify-center group-hover:bg-[var(--brand-primary)]/10 group-data-[active=true]:bg-[var(--brand-primary)]/10 transition-colors">
                              <Icon className="w-5 h-5 text-gray-600 dark:text-zinc-400 group-hover:text-[var(--brand-primary)]" />
                            </div>
                          )}
                          <div className="flex-1 text-left min-w-0">
                            <div className="flex items-center gap-2 mb-1">
                              <h4 className="text-sm font-semibold text-gray-900 dark:text-white truncate">
                                {hit.title}
                              </h4>
                              {hit.badge ? (
                                <Badge className="bg-gray-200 dark:bg-zinc-800 text-gray-700 dark:text-zinc-300 hover:bg-gray-200 dark:hover:bg-zinc-800 text-xs px-1.5 py-0">
                                  {hit.badge}
                                </Badge>
                              ) : null}
                            </div>
                            <p className="text-xs text-gray-600 dark:text-zinc-400 line-clamp-1">
                              {hit.subtitle}
                            </p>
                          </div>
                          <ArrowRight className={`flex-shrink-0 w-4 h-4 text-gray-400 dark:text-zinc-600 mt-3 ${ARROW_STATE_CLASS}`} />
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}

              {filteredResults.length > 0 ? (
                <p className="px-2 py-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-zinc-500">
                  Pages
                </p>
              ) : null}
              <div className="space-y-1">
                {filteredResults.map(({ route, icon: Icon }) => {
                  return (
                    <button
                      key={route.id}
                      type="button"
                      id={`quick-search-page-${route.id}`}
                      role="option"
                      aria-selected={activeKey === `page-${route.id}`}
                      {...navProps(`page-${route.id}`)}
                      onClick={() => handleResultClick(route)}
                      className={`w-full flex items-start gap-3 px-3 py-3 rounded-md text-left ${ROW_STATE_CLASS} group`}
                    >
                      <div className="flex-shrink-0 w-10 h-10 rounded-md bg-gray-100 dark:bg-zinc-900 flex items-center justify-center group-hover:bg-[var(--brand-primary)]/10 group-data-[active=true]:bg-[var(--brand-primary)]/10 transition-colors">
                        <Icon className="w-5 h-5 text-gray-600 dark:text-zinc-400 group-hover:text-[var(--brand-primary)]" />
                      </div>
                      <div className="flex-1 text-left min-w-0">
                        <div className="flex items-center gap-2 mb-1">
                          <h4 className="text-sm font-semibold text-gray-900 dark:text-white truncate">
                            {route.title}
                          </h4>
                          <Badge className="bg-gray-200 dark:bg-zinc-800 text-gray-700 dark:text-zinc-300 hover:bg-gray-200 dark:hover:bg-zinc-800 text-xs px-1.5 py-0">
                            {route.category}
                          </Badge>
                        </div>
                        <p className="text-xs text-gray-600 dark:text-zinc-400 line-clamp-1">
                          {route.url}
                        </p>
                      </div>
                      <ArrowRight className={`flex-shrink-0 w-4 h-4 text-gray-400 dark:text-zinc-600 mt-3 ${ARROW_STATE_CLASS}`} />
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            // No Results
            <div className="flex flex-col items-center justify-center py-16 px-4">
              <div className="w-16 h-16 rounded-full bg-gray-100 dark:bg-zinc-900 flex items-center justify-center mb-4">
                <Search className="w-8 h-8 text-gray-400 dark:text-zinc-600" />
              </div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                {isSearchingData ? "Searching..." : "No results found"}
              </h3>
              <p className="text-sm text-gray-500 dark:text-zinc-500 text-center">
                {isSearchingData
                  ? "Looking through pages and records"
                  : "Try a patient name, phone, UHID, invoice number or medicine"}
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="shrink-0 px-4 py-3 border-t border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
          {/* Quick Search answers one question at a time. When someone wants to
              keep pulling on the thread — follow-ups, charts, a saved thread —
              AI Report is the place for that, so it gets a way out of here. */}
          {canOpenAiReport && (
            <button
              type="button"
              // `chat=new` so the report opens on a blank thread rather than
              // resuming whatever was asked last — the question that sent the
              // person here is a new one.
              onClick={() => {
                onClose();
                setSearchQuery("");
                router.push("/reports/ai?chat=new");
              }}
              className="mb-3 flex w-full items-center justify-center gap-2 rounded-md border border-[var(--brand-primary)]/30 bg-white px-3 py-2 text-sm text-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/5 dark:bg-black"
            >
              <Sparkles className="h-4 w-4" />
              Go to AI Report
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
          {/* Keyboard hints mean nothing on a touch screen. */}
          <div className="hidden sm:flex items-center justify-between text-xs text-gray-500 dark:text-zinc-500">
            <div className="flex items-center gap-4">
              <div className="flex items-center gap-1.5">
                <kbd className="px-2 py-1 bg-white dark:bg-black border border-gray-300 dark:border-zinc-800 rounded text-xs">
                  ↑
                </kbd>
                <kbd className="px-2 py-1 bg-white dark:bg-black border border-gray-300 dark:border-zinc-800 rounded text-xs">
                  ↓
                </kbd>
                <span>Navigate</span>
              </div>
              <div className="flex items-center gap-1.5">
                <kbd className="px-2 py-1 bg-white dark:bg-black border border-gray-300 dark:border-zinc-800 rounded text-xs">
                  ↵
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



