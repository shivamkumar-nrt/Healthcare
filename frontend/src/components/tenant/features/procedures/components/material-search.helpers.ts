export type MaterialSearchState = {
  isFocused: boolean;
  isOpen: boolean;
  highlightedIndex: number;
};

export type MaterialSearchAction =
  | { type: "focus"; hasSuggestions: boolean; isExactMatch: boolean }
  | { type: "input-change"; query: string }
  | { type: "suggestions-updated"; query: string; hasSuggestions: boolean }
  | { type: "open-with-highlight" }
  | { type: "move-highlight"; direction: "next" | "previous"; itemCount: number }
  | { type: "escape" }
  | { type: "outside-click" }
  | { type: "select" };

export const DEFAULT_MATERIAL_SEARCH_STATE: MaterialSearchState = {
  isFocused: false,
  isOpen: false,
  highlightedIndex: -1,
};

export function shouldRequestRemoteSuggestions(
  state: MaterialSearchState,
  query: string,
) {
  return state.isFocused && state.isOpen && query.trim().length > 0;
}

export function shouldAppendSearchRowOnEnter(
  state: MaterialSearchState,
  query: string,
  itemCount: number,
) {
  if (!query.trim()) {
    return false;
  }

  return (
    !state.isOpen ||
    itemCount === 0 ||
    state.highlightedIndex < 0 ||
    state.highlightedIndex >= itemCount
  );
}

export function reduceMaterialSearchState(
  state: MaterialSearchState,
  action: MaterialSearchAction,
): MaterialSearchState {
  switch (action.type) {
    case "focus":
      return {
        ...state,
        isFocused: true,
        isOpen: action.hasSuggestions && !action.isExactMatch,
      };
    case "input-change":
      return {
        ...state,
        isFocused: true,
        isOpen: action.query.trim().length > 0,
        highlightedIndex: -1,
      };
    case "suggestions-updated":
      return {
        ...state,
        isOpen:
          state.isFocused &&
          state.isOpen &&
          action.query.trim().length > 0 &&
          action.hasSuggestions,
      };
    case "open-with-highlight":
      return {
        ...state,
        isOpen: true,
        highlightedIndex: 0,
      };
    case "move-highlight":
      if (!state.isOpen || action.itemCount <= 0) {
        return state;
      }

      return {
        ...state,
        highlightedIndex:
          action.direction === "next"
            ? state.highlightedIndex < action.itemCount - 1
              ? state.highlightedIndex + 1
              : 0
            : state.highlightedIndex > 0
              ? state.highlightedIndex - 1
              : action.itemCount - 1,
      };
    case "escape":
    case "outside-click":
      return {
        ...state,
        isOpen: false,
        highlightedIndex: -1,
        isFocused: action.type === "outside-click" ? false : state.isFocused,
      };
    case "select":
      return {
        ...state,
        isOpen: false,
        highlightedIndex: -1,
        isFocused: true,
      };
    default:
      return state;
  }
}
