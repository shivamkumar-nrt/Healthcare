import { ApiEndpoints } from "@/config/api";
import { clientApi } from "@/lib/client-api";
import type { RecentSearchItem } from "@/types/navigation";
import type { TenantNavigationManifest } from "@/lib/tenant-navigation-manifest";

interface BookmarksResponse {
  bookmarks: string[];
}

interface ToggleBookmarkResponse {
  routeId: string;
  bookmarked: boolean;
  bookmarks: string[];
}

interface RecentSearchesResponse {
  recentSearches: RecentSearchItem[];
}

interface DeleteRecentSearchResponse {
  removed: boolean;
  clearedAll: boolean;
  recentSearches: RecentSearchItem[];
}

export const navigationService = {
  /**
   * The tree, route rules and permission maps the tenant dashboard renders
   * itself from. Static per deployment, so it is fetched once per session and
   * cached; see `AuthContext`.
   */
  getTenantManifest: async (): Promise<TenantNavigationManifest> => {
    return clientApi<TenantNavigationManifest>(
      ApiEndpoints.Navigation.TenantManifest,
    );
  },

  getBookmarks: async (): Promise<BookmarksResponse> => {
    return clientApi<BookmarksResponse>(ApiEndpoints.Navigation.Bookmarks);
  },

  replaceBookmarks: async (bookmarks: string[]): Promise<BookmarksResponse> => {
    return clientApi<BookmarksResponse>(ApiEndpoints.Navigation.Bookmarks, {
      method: "PUT",
      body: JSON.stringify({ bookmarks }),
    });
  },

  toggleBookmark: async (routeId: string): Promise<ToggleBookmarkResponse> => {
    return clientApi<ToggleBookmarkResponse>(ApiEndpoints.Navigation.ToggleBookmark, {
      method: "POST",
      body: JSON.stringify({ routeId }),
    });
  },

  getRecentSearches: async (): Promise<RecentSearchesResponse> => {
    return clientApi<RecentSearchesResponse>(ApiEndpoints.Navigation.RecentSearches);
  },

  addRecentSearch: async (term: string): Promise<RecentSearchesResponse> => {
    return clientApi<RecentSearchesResponse>(ApiEndpoints.Navigation.RecentSearches, {
      method: "POST",
      body: JSON.stringify({ term }),
    });
  },

  removeRecentSearch: async (term: string): Promise<DeleteRecentSearchResponse> => {
    const query = new URLSearchParams();
    query.set("term", term);
    return clientApi<DeleteRecentSearchResponse>(
      `${ApiEndpoints.Navigation.RecentSearches}?${query.toString()}`,
      { method: "DELETE" },
    );
  },

  clearRecentSearches: async (): Promise<DeleteRecentSearchResponse> => {
    return clientApi<DeleteRecentSearchResponse>(ApiEndpoints.Navigation.RecentSearches, {
      method: "DELETE",
    });
  },
};
