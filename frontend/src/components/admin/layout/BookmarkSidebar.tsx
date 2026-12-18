"use client";

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { SHEET_BRAND_HEADER_ICON_BUTTON_CLASS } from "@/components/ui/sheet-styles";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Bookmark, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import navigationIndex from "@/data/navigation-index.generated.json";
import { navigationService } from "@/services/navigation.service";
import { useAuth } from "@/contexts/AuthContext";
import type { NavigationRouteItem } from "@/types/navigation";

export function BookmarkSidebar({
  isOpen,
  onClose,
  hideSubscriptions = false,
}: {
  isOpen: boolean;
  onClose: () => void;
  hideSubscriptions?: boolean;
}) {
  const router = useRouter();
  const { can } = useAuth();
  const canToggleBookmark = can("setting", "update");
  const [activeTab, setActiveTab] = useState("favorites");
  const [bookmarkedIds, setBookmarkedIds] = useState<string[]>([]);

  const allPages = useMemo(() => {
    const scope = hideSubscriptions ? "tenant" : "admin";
    return (navigationIndex as NavigationRouteItem[]).filter(
      (route) => route.scope === scope,
    );
  }, [hideSubscriptions]);

  const myFavorites = useMemo(
    () => allPages.filter((page) => bookmarkedIds.includes(page.id)),
    [allPages, bookmarkedIds],
  );

  useEffect(() => {
    if (!isOpen) return;
    const load = async () => {
      try {
        const response = await navigationService.getBookmarks();
        setBookmarkedIds(response.bookmarks);
      } catch {
        setBookmarkedIds([]);
      }
    };
    void load();
  }, [isOpen]);

  const handleNavigate = (url: string) => {
    router.push(url);
    onClose();
  };

  const toggleBookmark = async (id: string) => {
    const previous = bookmarkedIds;
    const next = previous.includes(id)
      ? previous.filter((bookmarkId) => bookmarkId !== id)
      : [...previous, id];
    setBookmarkedIds(next);

    try {
      const response = await navigationService.toggleBookmark(id);
      setBookmarkedIds(response.bookmarks);
    } catch {
      setBookmarkedIds(previous);
    }
  };

  const handleClose = useCallback(() => {
    onClose();
  }, [onClose]);

  return (
    <Sheet open={isOpen} onOpenChange={(open) => !open && handleClose()}>
      <SheetContent
        side="right"
        className="w-full sm:w-[420px] p-0 gap-0 border-l border-gray-200 dark:border-zinc-800 bg-white dark:bg-black [&>button]:hidden sm:max-w-none text-black dark:text-white"
      >
        <SheetHeader
          variant="brand"
          className="flex-row items-center justify-between pr-4"
        >
          <div className="flex items-center gap-3">
            <Bookmark className="w-5 h-5 text-white/90" />
            <SheetTitle>
              Bookmarks
            </SheetTitle>
            {myFavorites.length > 0 && (
              <Badge className="bg-white text-[var(--brand-primary)] hover:bg-white h-5 min-w-[20px] flex items-center justify-center px-1.5 border-none">
                {myFavorites.length}
              </Badge>
            )}
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={handleClose}
            className={`h-8 w-8 ${SHEET_BRAND_HEADER_ICON_BUTTON_CLASS}`}
          >
            <X className="w-4 h-4" />
          </Button>
          <SheetDescription className="sr-only">
            Quick access to your saved items.
          </SheetDescription>
        </SheetHeader>

        <div className="border-b border-gray-200 dark:border-zinc-800">
          <Tabs
            value={activeTab}
            onValueChange={setActiveTab}
            className="w-full"
          >
            <TabsList className="w-full justify-start rounded-none bg-transparent p-0 h-auto">
              <TabsTrigger
                value="favorites"
                className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 data-[state=active]:first:border-l-0 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none text-gray-500 dark:text-gray-400 data-[state=active]:text-gray-900 data-[state=active]:dark:text-white"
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
                className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none -ml-[1px] text-gray-500 dark:text-gray-400 data-[state=active]:text-gray-900 data-[state=active]:dark:text-white"
              >
                Available
                {allPages.length > 0 && (
                  <span className="ml-2 text-xs text-gray-500 dark:text-zinc-500">
                    {allPages.length}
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
                                <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1 group-hover:text-primary transition-colors">
                                  {page.title}
                                </h3>
                                <p className="text-xs text-gray-500 dark:text-zinc-500">
                                  {page.category}
                                </p>
                              </button>
                            </div>
                            {canToggleBookmark && (
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => void toggleBookmark(page.id)}
                                className="h-8 w-8 shrink-0 text-gray-500 dark:text-zinc-500 hover:text-primary dark:hover:text-primary hover:bg-gray-200 dark:hover:bg-zinc-800"
                              >
                                <Bookmark
                                  className={`w-4 h-4 transition-colors ${
                                    isBookmarked ? "fill-primary text-primary" : ""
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
                {allPages.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-16 px-4">
                    <Bookmark className="w-12 h-12 text-gray-300 dark:text-zinc-700 mb-3" />
                    <p className="text-sm text-gray-500 dark:text-zinc-500 text-center">
                      No pages available
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-gray-200 dark:divide-zinc-800 border-t border-b border-gray-200 dark:border-zinc-800">
                    {allPages.map((page) => {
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
                                <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1 group-hover:text-primary transition-colors">
                                  {page.title}
                                </h3>
                                <p className="text-xs text-gray-500 dark:text-zinc-500">
                                  {page.category}
                                </p>
                              </button>
                            </div>
                            {canToggleBookmark && (
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => void toggleBookmark(page.id)}
                                className="h-8 w-8 shrink-0 text-gray-500 dark:text-zinc-500 hover:text-primary dark:hover:text-primary hover:bg-gray-200 dark:hover:bg-zinc-800"
                              >
                                <Bookmark
                                  className={`w-4 h-4 transition-colors ${
                                    isBookmarked ? "fill-primary text-primary" : ""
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
      </SheetContent>
    </Sheet>
  );
}
