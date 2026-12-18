"use client";

import * as React from "react";
import * as SelectPrimitive from "@radix-ui/react-select";
import {
  CheckIcon,
  ChevronDownIcon,
  SearchIcon,
  ChevronUpIcon,
} from "lucide-react";

import { belongsInSearchBox } from "./select-search-keys";
import { cn } from "./utils";

type SelectSearchContextValue = {
  query: string;
  searchable: boolean;
  setQuery: React.Dispatch<React.SetStateAction<string>>;
  setMatchState: (id: string, matches: boolean) => void;
  visibleItemCount: number;
};

const SelectSearchContext = React.createContext<SelectSearchContextValue | null>(
  null,
);

function getSearchText(children: React.ReactNode): string {
  return React.Children.toArray(children)
    .map((child) => {
      if (typeof child === "string" || typeof child === "number") {
        return String(child);
      }

      if (React.isValidElement<{ children?: React.ReactNode }>(child)) {
        return getSearchText(child.props.children);
      }

      return "";
    })
    .join(" ")
    .trim();
}

function Select({
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Root>) {
  return <SelectPrimitive.Root data-slot="select" {...props} />;
}

function SelectGroup({
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Group>) {
  return <SelectPrimitive.Group data-slot="select-group" {...props} />;
}

function SelectValue({
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Value>) {
  return <SelectPrimitive.Value data-slot="select-value" {...props} />;
}

function SelectTrigger({
  className,
  size = "default",
  children,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Trigger> & {
  size?: "sm" | "default";
}) {
  return (
    <SelectPrimitive.Trigger
      data-slot="select-trigger"
      data-size={size}
      className={cn(
        "border-stone-300 dark:border-stone-700 data-[placeholder]:text-muted-foreground [&_svg:not([class*='text-'])]:text-muted-foreground focus-visible:border-gold-500 focus-visible:ring-2 focus-visible:ring-gold-500/20 data-[state=open]:border-gold-500 aria-invalid:border-destructive dark:bg-zinc-900 dark:hover:bg-zinc-800 flex w-full items-center justify-between gap-2 rounded-sm border bg-input-background px-3 py-1 text-sm whitespace-nowrap transition-[color,box-shadow] outline-none disabled:cursor-not-allowed disabled:opacity-50 data-[size=default]:h-10 data-[size=sm]:h-8 *:data-[slot=select-value]:line-clamp-1 *:data-[slot=select-value]:flex *:data-[slot=select-value]:items-center *:data-[slot=select-value]:gap-2 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
    >
      {children}
      <SelectPrimitive.Icon asChild>
        <ChevronDownIcon className="size-4 opacity-50" />
      </SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
  );
}

function SelectContent({
  className,
  children,
  position = "popper",
  searchable = true,
  searchPlaceholder = "Search...",
  hideSearch = false,
  emptyAction,
  onKeyDownCapture,
  onCloseAutoFocus,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Content> & {
  searchable?: boolean;
  searchPlaceholder?: string;
  hideSearch?: boolean;
  /**
   * Offered when a search matches nothing — e.g. "Add 'Vitamin B12' as a new
   * test". Gets the typed text. Without it the list just says no match.
   */
  emptyAction?: (query: string) => React.ReactNode;
}) {
  const isSearchEnabled = searchable && !hideSearch;
  const [query, setQuery] = React.useState("");
  const searchInputRef = React.useRef<HTMLInputElement>(null);

  // Radix's type-to-jump would take every key typed in the search box, and
  // hovering an option moves focus onto it. Keys typed in the box stay there
  // (arrows, Tab and Escape still reach the list), and a letter or delete typed while
  // an option has focus goes back into the box.
  const handleKeyDownCapture = (
    event: React.KeyboardEvent<HTMLDivElement>,
  ) => {
    onKeyDownCapture?.(event);
    if (!isSearchEnabled || event.defaultPrevented) return;

    if (event.target === searchInputRef.current) {
      if (!["ArrowDown", "ArrowUp", "Tab", "Escape"].includes(event.key)) {
        event.stopPropagation();
      }
      return;
    }

    if (belongsInSearchBox(event)) {
      searchInputRef.current?.focus();
      event.stopPropagation();
    }
  };

  // Each opening starts with an empty search.
  const handleCloseAutoFocus = (event: Event) => {
    setQuery("");
    onCloseAutoFocus?.(event);
  };
  const [matches, setMatches] = React.useState<Record<string, boolean>>({});

  const setMatchState = React.useCallback((id: string, isMatch: boolean) => {
    setMatches((current) => {
      if (current[id] === isMatch) {
        return current;
      }

      return {
        ...current,
        [id]: isMatch,
      };
    });
  }, []);

  const visibleItemCount = React.useMemo(
    () => Object.values(matches).filter(Boolean).length,
    [matches],
  );

  const contextValue = React.useMemo(
    () => ({
      query,
      searchable: isSearchEnabled,
      setQuery,
      setMatchState,
      visibleItemCount,
    }),
    [query, isSearchEnabled, setMatchState, visibleItemCount],
  );

  return (
    <SelectSearchContext.Provider value={contextValue}>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content
          data-slot="select-content"
          className={cn(
            "bg-popover text-popover-foreground data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 relative z-50 max-h-(--radix-select-content-available-height) min-w-[8rem] origin-(--radix-select-content-transform-origin) overflow-x-hidden rounded-sm border border-stone-200 dark:border-stone-800 shadow-none",
            position === "popper" &&
              "data-[side=bottom]:translate-y-1 data-[side=left]:-translate-x-1 data-[side=right]:translate-x-1 data-[side=top]:-translate-y-1",
            className,
          )}
          position={position}
          {...props}
          onKeyDownCapture={handleKeyDownCapture}
          onCloseAutoFocus={handleCloseAutoFocus}
        >
          {isSearchEnabled ? (
            <div className="border-b border-border px-3 py-2">
              <div className="flex h-8 items-center gap-2 rounded-md border border-input bg-input-background px-2.5 dark:bg-zinc-900">
                <SearchIcon className="size-3.5 shrink-0 opacity-50" />
                <input
                  ref={searchInputRef}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={searchPlaceholder}
                  className="placeholder:text-muted-foreground h-full w-full bg-transparent text-sm outline-none"
                />
              </div>
            </div>
          ) : null}
          <SelectScrollUpButton />
          <SelectPrimitive.Viewport
            className={cn(
              "p-1",
              position === "popper" &&
                "w-full min-w-[var(--radix-select-trigger-width)] scroll-my-1",
              isSearchEnabled
                ? "max-h-[240px]"
                : "h-[var(--radix-select-trigger-height)]",
            )}
          >
            {children}
            {isSearchEnabled && query.trim() !== "" && visibleItemCount === 0 ? (
              <div className="px-2 py-6 text-center text-sm text-muted-foreground">
                No matching options
                {emptyAction ? (
                  <div className="mt-2">{emptyAction(query.trim())}</div>
                ) : null}
              </div>
            ) : null}
          </SelectPrimitive.Viewport>
          <SelectScrollDownButton />
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectSearchContext.Provider>
  );
}

function SelectLabel({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Label>) {
  return (
    <SelectPrimitive.Label
      data-slot="select-label"
      className={cn("text-muted-foreground px-2 py-1.5 text-xs", className)}
      {...props}
    />
  );
}

function SelectItem({
  className,
  children,
  searchText,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Item> & {
  searchText?: string;
}) {
  const searchContext = React.useContext(SelectSearchContext);
  const itemId = React.useId();
  const normalizedQuery = searchContext?.query.trim().toLowerCase() ?? "";
  const normalizedText = (
    searchText ??
    props.textValue ??
    getSearchText(children)
  )
    .toLowerCase()
    .trim();

  const isMatch =
    !searchContext?.searchable ||
    normalizedQuery === "" ||
    normalizedText.includes(normalizedQuery);

  React.useEffect(() => {
    searchContext?.setMatchState(itemId, isMatch);

    return () => {
      searchContext?.setMatchState(itemId, false);
    };
  }, [isMatch, itemId, searchContext]);

  if (!isMatch) {
    return null;
  }

  return (
    <SelectPrimitive.Item
      data-slot="select-item"
      className={cn(
        "focus:bg-accent focus:text-accent-foreground [&_svg:not([class*='text-'])]:text-muted-foreground rd-slide relative flex w-full cursor-default items-center gap-2 rounded-sm py-1.5 pr-8 pl-2 text-sm outline-hidden select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 *:[span]:last:flex *:[span]:last:items-center *:[span]:last:gap-2",
        className,
      )}
      {...props}
    >
      <span className="absolute right-2 flex size-3.5 items-center justify-center">
        <SelectPrimitive.ItemIndicator>
          <CheckIcon className="size-4" />
        </SelectPrimitive.ItemIndicator>
      </span>
      <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
    </SelectPrimitive.Item>
  );
}

function SelectSeparator({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Separator>) {
  return (
    <SelectPrimitive.Separator
      data-slot="select-separator"
      className={cn("bg-border pointer-events-none -mx-1 my-1 h-px", className)}
      {...props}
    />
  );
}

function SelectScrollUpButton({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.ScrollUpButton>) {
  return (
    <SelectPrimitive.ScrollUpButton
      data-slot="select-scroll-up-button"
      className={cn(
        "flex cursor-default items-center justify-center py-1",
        className,
      )}
      {...props}
    >
      <ChevronUpIcon className="size-4" />
    </SelectPrimitive.ScrollUpButton>
  );
}

function SelectScrollDownButton({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.ScrollDownButton>) {
  return (
    <SelectPrimitive.ScrollDownButton
      data-slot="select-scroll-down-button"
      className={cn(
        "flex cursor-default items-center justify-center py-1",
        className,
      )}
      {...props}
    >
      <ChevronDownIcon className="size-4" />
    </SelectPrimitive.ScrollDownButton>
  );
}

export {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectScrollDownButton,
  SelectScrollUpButton,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
};
