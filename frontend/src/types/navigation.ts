export interface NavigationRouteItem {
  id: string;
  url: string;
  title: string;
  category: string;
  scope: "admin" | "tenant";
}

export interface RecentSearchItem {
  term: string;
  lastSearchedAt: string;
}
