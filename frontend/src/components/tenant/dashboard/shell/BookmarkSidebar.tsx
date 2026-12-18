"use client";

import { Bookmark, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import navigationIndex from "@/data/navigation-index.generated.json";
import { navigationService } from "@/services/navigation.service";
import { useAuth } from "@/contexts/AuthContext";
import type { NavigationRouteItem } from "@/types/navigation";
import {
  SHEET_BRAND_HEADER_CHIP_CLASS,
  SHEET_BRAND_HEADER_ICON_BUTTON_CLASS,
  SIDE_PANEL_BRAND_HEADER_CLASS,
  SIDE_PANEL_BRAND_TITLE_CLASS,
} from "@/components/ui/sheet-styles";

interface BookmarkSidebarProps {
  isOpen: boolean;
  onClose: () => void;
}

const tenantPages = (navigationIndex as NavigationRouteItem[]).filter(
  (route) => route.scope === "tenant",
);

export function BookmarkSidebar({ isOpen, onClose }: BookmarkSidebarProps) {
  const router = useRouter();
  const { can } = useAuth();
  const canUpdateBookmarks = can("navigation", "update");
  const [activeTab, setActiveTab] = useState("favorites");
  const [bookmarkedIds, setBookmarkedIds] = useState<string[]>([]);

  const handleNavigate = (url: string) => {
    router.push(url);
    onClose();
  };

  const toggleBookmark = (id: string) => {
    const next = bookmarkedIds.includes(id)
      ? bookmarkedIds.filter((bid) => bid !== id)
      : [...bookmarkedIds, id];
    setBookmarkedIds(next);
    void navigationService.replaceBookmarks(next).catch(() => undefined);
  };

  const myFavorites = useMemo(
    () => tenantPages.filter((page) => bookmarkedIds.includes(page.id)),
    [bookmarkedIds],
  );

  useEffect(() => {
    if (!isOpen) return;

    const loadBookmarks = async () => {
      try {
        const response = await navigationService.getBookmarks();
        setBookmarkedIds(
          response.bookmarks.filter((id) =>
            tenantPages.some((page) => page.id === id),
          ),
        );
      } catch {
        setBookmarkedIds([]);
      }
    };

    void loadBookmarks();
  }, [isOpen]);

  return (
    <>
      {/* Backdrop */}
      {isOpen && (
        <div
          className="fixed inset-0 bg-black/20 dark:bg-black/40 z-40 cursor-pointer"
          onClick={onClose}
        />
      )}

      {/* Sidebar */}
      <div
        className={`fixed top-0 right-0 h-full w-full md:w-[420px] bg-white dark:bg-black border-l border-gray-200 dark:border-zinc-800 z-50 transform transition-transform duration-300 ease-in-out ${
          isOpen ? "translate-x-0" : "translate-x-full"
        }`}
      >
        {/* Header */}
        <div className={SIDE_PANEL_BRAND_HEADER_CLASS}>
          <div className="flex items-center gap-3">
            <Bookmark className="w-5 h-5 text-white/90" />
            <h2 className={SIDE_PANEL_BRAND_TITLE_CLASS}>
              Bookmarks
            </h2>
            {myFavorites.length > 0 && (
              <Badge className={`h-5 min-w-[20px] flex items-center justify-center px-1.5 text-[var(--brand-primary)] hover:bg-white ${SHEET_BRAND_HEADER_CHIP_CLASS}`}>
                {myFavorites.length}
              </Badge>
            )}
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={onClose}
            className={`h-8 w-8 ${SHEET_BRAND_HEADER_ICON_BUTTON_CLASS}`}
          >
            <X className="w-4 h-4" />
          </Button>
        </div>

        {/* Tabs */}
        <div className="border-b border-gray-200 dark:border-zinc-800">
          <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
            <TabsList className="w-full justify-start rounded-none bg-transparent p-0 h-auto">
              <TabsTrigger
                value="favorites"
                className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 data-[state=active]:first:border-l-0 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none"
              >
                My Favorites
                {myFavorites.length > 0 && (
                  <span className="ml-2 text-xs text-gray-500 dark:text-zinc-500">
                    {myFavorites.length}
                  </span>
                )}
              </TabsTrigger>
              <TabsTrigger
                value="available"
                className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none -ml-[1px]"
              >
                Available
                {tenantPages.length > 0 && (
                  <span className="ml-2 text-xs text-gray-500 dark:text-zinc-500">
                    {tenantPages.length}
                  </span>
                )}
              </TabsTrigger>
            </TabsList>

            <TabsContent value="favorites" className="mt-0 p-0">
              <ScrollArea className="h-[calc(100vh-132px)]">
                {myFavorites.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-16 px-4">
                    <Bookmark className="w-12 h-12 text-gray-300 dark:text-zinc-700 mb-3" />
                    <p className="text-sm font-medium text-gray-900 dark:text-white mb-1">
                      No bookmarks yet
                    </p>
                    <p className="text-sm text-gray-500 dark:text-zinc-500 text-center">
                      Bookmark your favorite pages for quick access
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-gray-200 dark:divide-zinc-800 border-t border-b border-gray-200 dark:border-zinc-800">
                    {myFavorites.map((page) => {
                      const isBookmarked = bookmarkedIds.includes(page.id);
                      return (
                        <div
                          key={page.id}
                          className="px-4 py-4 hover:bg-gray-50 dark:hover:bg-zinc-900 transition-colors"
                        >
                          <div className="flex items-start gap-3">
                            <div className="flex-1 min-w-0">
                              <button
                                onClick={() => handleNavigate(page.url)}
                                className="w-full text-left group"
                              >
                                <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1 group-hover:text-[var(--brand-primary)] transition-colors">
                                  {page.title}
                                </h3>
                                <p className="text-xs text-gray-500 dark:text-zinc-500">
                                  {page.category}
                                </p>
                              </button>
                            </div>
                            {canUpdateBookmarks && (
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => toggleBookmark(page.id)}
                                className="h-8 w-8 flex-shrink-0 text-gray-500 dark:text-zinc-500 hover:text-[var(--brand-primary)] dark:hover:text-[var(--brand-primary)] hover:bg-gray-200 dark:hover:bg-zinc-800"
                              >
                                <Bookmark
                                  className={`w-4 h-4 transition-colors ${
                                    isBookmarked
                                      ? "fill-[var(--brand-primary)] text-[var(--brand-primary)]"
                                      : ""
                                  }`}
                                />
                              </Button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </ScrollArea>
            </TabsContent>

            <TabsContent value="available" className="mt-0 p-0">
              <ScrollArea className="h-[calc(100vh-132px)]">
                {tenantPages.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-16 px-4">
                    <Bookmark className="w-12 h-12 text-gray-300 dark:text-zinc-700 mb-3" />
                    <p className="text-sm text-gray-500 dark:text-zinc-500 text-center">
                      No pages available
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-gray-200 dark:divide-zinc-800 border-t border-b border-gray-200 dark:border-zinc-800">
                    {tenantPages.map((page) => {
                      const isBookmarked = bookmarkedIds.includes(page.id);
                      return (
                        <div
                          key={page.id}
                          className="px-4 py-4 hover:bg-gray-50 dark:hover:bg-zinc-900 transition-colors"
                        >
                          <div className="flex items-start gap-3">
                            <div className="flex-1 min-w-0">
                              <button
                                onClick={() => handleNavigate(page.url)}
                                className="w-full text-left group"
                              >
                                <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1 group-hover:text-[var(--brand-primary)] transition-colors">
                                  {page.title}
                                </h3>
                                <p className="text-xs text-gray-500 dark:text-zinc-500">
                                  {page.category}
                                </p>
                              </button>
                            </div>
                            {canUpdateBookmarks && (
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => toggleBookmark(page.id)}
                                className="h-8 w-8 flex-shrink-0 text-gray-500 dark:text-zinc-500 hover:text-[var(--brand-primary)] dark:hover:text-[var(--brand-primary)] hover:bg-gray-200 dark:hover:bg-zinc-800"
                              >
                                <Bookmark
                                  className={`w-4 h-4 transition-colors ${
                                    isBookmarked
                                      ? "fill-[var(--brand-primary)] text-[var(--brand-primary)]"
                                      : ""
                                  }`}
                                />
                              </Button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </ScrollArea>
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </>
  );
}



