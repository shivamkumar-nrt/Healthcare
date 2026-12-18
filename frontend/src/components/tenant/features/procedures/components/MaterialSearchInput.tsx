"use client";

/* eslint-disable react-hooks/set-state-in-effect */
import { useState, useRef, useEffect, useMemo } from "react";
import { Search, Package, Check } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  DEFAULT_MATERIAL_SEARCH_STATE,
  reduceMaterialSearchState,
  shouldAppendSearchRowOnEnter,
  shouldRequestRemoteSuggestions,
} from "./material-search.helpers";

type MaterialCategory =
  | "Medicine"
  | "Consumable"
  | "Disposable"
  | "Implant"
  | "Instrument"
  | "Suture"
  | "Anesthesia";
type MaterialUnit =
  | "pcs"
  | "ml"
  | "mg"
  | "strips"
  | "vials"
  | "sets"
  | "pairs"
  | "rolls"
  | "sachets"
  | "ampoules"
  | "units"
  | "g"
  | "kg"
  | "L"
  | "cylinders";
type MasterMaterial = {
  id?: string;
  name: string;
  category: MaterialCategory;
  defaultUnit: MaterialUnit;
  defaultUnitCost: number;
  availableQty?: number;
  usageType?: "Single Use" | "Reusable";
};

const CATEGORY_STYLE: Record<string, { color: string; bg: string }> = {
  Medicine: { color: "#10b981", bg: "rgba(16,185,129,0.12)" },
  Consumable: { color: "var(--brand-primary)", bg: "color-mix(in srgb, var(--brand-primary) 12%, transparent)" },
  Disposable: { color: "#f59e0b", bg: "rgba(245,158,11,0.12)" },
  Implant: { color: "#8b5cf6", bg: "rgba(139,92,246,0.12)" },
  Instrument: { color: "#6b7280", bg: "rgba(107,114,128,0.12)" },
  Suture: { color: "#ec4899", bg: "rgba(236,72,153,0.12)" },
  Anesthesia: { color: "#06b6d4", bg: "rgba(6,182,212,0.12)" },
};

interface MaterialSearchInputProps {
  value: string;
  onChange: (value: string) => void;
  onSelect: (item: {
    id?: string;
    name: string;
    category: MaterialCategory;
    unit: MaterialUnit;
    unitCost: number;
    availableQty?: number;
    usageType?: "Single Use" | "Reusable";
  }) => void;
  loadSuggestions?: (query: string) => Promise<
    Array<{
      id?: string;
      name: string;
      category: MaterialCategory;
      unit: MaterialUnit;
      unitCost: number;
      availableQty?: number;
      usageType?: "Single Use" | "Reusable";
    }>
  >;
  onEnterNewItem?: () => void;
  placeholder?: string;
  className?: string;
  requireSelection?: boolean;
  selectedId?: string;
}

export function MaterialSearchInput({
  value,
  onChange,
  onSelect,
  loadSuggestions,
  onEnterNewItem,
  placeholder = "Search or type item name...",
  className = "",
  requireSelection = false,
  selectedId = "",
}: MaterialSearchInputProps) {
  const [interactionState, setInteractionState] = useState(
    DEFAULT_MATERIAL_SEARCH_STATE,
  );
  const { isFocused, isOpen } = interactionState;
  const [openUpward, setOpenUpward] = useState(false);
  const [remoteItems, setRemoteItems] = useState<MasterMaterial[]>([]);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!loadSuggestions) {
      return;
    }

    const query = value.trim();
    if (!query) {
      setRemoteItems([]);
      setInteractionState((current) =>
        reduceMaterialSearchState(current, {
          type: "suggestions-updated",
          query,
          hasSuggestions: false,
        }),
      );
      return;
    }

    if (
      !shouldRequestRemoteSuggestions(
        { isFocused, isOpen, highlightedIndex: -1 },
        query,
      )
    ) {
      return;
    }

    let isCancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const items = await loadSuggestions(query);
        if (isCancelled) {
          return;
        }

        setRemoteItems(
          items.map((item, index) => ({
            id: item.id ?? `remote-${item.name}-${index}`,
            name: item.name,
            category: item.category,
            defaultUnit: item.unit,
            defaultUnitCost: item.unitCost,
            availableQty: item.availableQty,
            usageType: item.usageType,
          })),
        );
        setInteractionState((current) =>
          reduceMaterialSearchState(current, {
            type: "suggestions-updated",
            query,
            hasSuggestions: items.length > 0,
          }),
        );
      } catch {
        if (!isCancelled) {
          setRemoteItems([]);
          setInteractionState((current) =>
            reduceMaterialSearchState(current, {
              type: "suggestions-updated",
              query,
              hasSuggestions: false,
            }),
          );
        }
      }
    }, 350);

    return () => {
      isCancelled = true;
      window.clearTimeout(timer);
    };
  }, [isFocused, isOpen, loadSuggestions, value]);

  const filteredItems = useMemo(() => {
    return loadSuggestions ? remoteItems : [];
  }, [loadSuggestions, remoteItems]);

  useEffect(() => {
    if (interactionState.highlightedIndex >= 0 && listRef.current) {
      const items = listRef.current.querySelectorAll("[data-item-index]");
      items[interactionState.highlightedIndex]?.scrollIntoView({
        block: "nearest",
      });
    }
  }, [interactionState.highlightedIndex]);

  // Close on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setInteractionState((current) =>
          reduceMaterialSearchState(current, { type: "outside-click" }),
        );
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const handleSelect = (item: MasterMaterial) => {
    onSelect({
      id: item.id,
      name: item.name,
      category: item.category,
      unit: item.defaultUnit,
      unitCost: item.defaultUnitCost,
      availableQty: item.availableQty,
      usageType: item.usageType,
    });
    setInteractionState((current) =>
      reduceMaterialSearchState(current, { type: "select" }),
    );
    inputRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!interactionState.isOpen || filteredItems.length === 0) {
      if (
        e.key === "Enter" &&
        onEnterNewItem &&
        shouldAppendSearchRowOnEnter(
          interactionState,
          value,
          filteredItems.length,
        )
      ) {
        e.preventDefault();
        onEnterNewItem();
        return;
      }

      if (
        e.key === "ArrowDown" &&
        value.length > 0 &&
        filteredItems.length > 0
      ) {
        setInteractionState((current) =>
          reduceMaterialSearchState(current, {
            type: "open-with-highlight",
          }),
        );
        e.preventDefault();
      }
      return;
    }

    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setInteractionState((current) =>
          reduceMaterialSearchState(current, {
            type: "move-highlight",
            direction: "next",
            itemCount: filteredItems.length,
          }),
        );
        break;
      case "ArrowUp":
        e.preventDefault();
        setInteractionState((current) =>
          reduceMaterialSearchState(current, {
            type: "move-highlight",
            direction: "previous",
            itemCount: filteredItems.length,
          }),
        );
        break;
      case "Enter":
        e.preventDefault();
        if (
          interactionState.highlightedIndex >= 0 &&
          interactionState.highlightedIndex < filteredItems.length
        ) {
          handleSelect(filteredItems[interactionState.highlightedIndex]);
          break;
        }
        if (
          onEnterNewItem &&
          shouldAppendSearchRowOnEnter(
            interactionState,
            value,
            filteredItems.length,
          )
        ) {
          onEnterNewItem();
        }
        break;
      case "Escape":
        setInteractionState((current) =>
          reduceMaterialSearchState(current, { type: "escape" }),
        );
        break;
    }
  };

  const showDropdown = interactionState.isOpen && filteredItems.length > 0;
  const isExactMatch = remoteItems.some(
    (m) => m.name.toLowerCase() === value.toLowerCase(),
  );

  // Determine if dropdown should open upward when about to show
  useEffect(() => {
    if (showDropdown && containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      const dropdownHeight = 300;
      const spaceBelow = window.innerHeight - rect.bottom;
      const spaceAbove = rect.top;
      setOpenUpward(spaceBelow < dropdownHeight && spaceAbove > spaceBelow);
    } else {
      setOpenUpward(false);
    }
  }, [showDropdown]);

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <div className="relative">
        <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3 h-3 text-gray-400 dark:text-zinc-500 pointer-events-none" />
        <input
          ref={inputRef}
          type="text"
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            setInteractionState((current) =>
              reduceMaterialSearchState(current, {
                type: "input-change",
                query: e.target.value,
              }),
            );
          }}
          onFocus={() => {
            setInteractionState((current) =>
              reduceMaterialSearchState(current, {
                type: "focus",
                hasSuggestions: filteredItems.length > 0,
                isExactMatch,
              }),
            );
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className="flex h-8 w-full rounded-md border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black pl-7 pr-3 py-1 text-xs text-gray-900 dark:text-white placeholder:text-gray-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-1 focus:ring-[var(--brand-primary)] focus:border-[var(--brand-primary)] transition-colors"
          autoComplete="off"
          role="combobox"
          aria-controls={
            showDropdown ? "material-search-input-listbox" : undefined
          }
          aria-expanded={showDropdown}
          aria-autocomplete="list"
        />
        {(isExactMatch || selectedId) && (
          <Check className="absolute right-2 top-1/2 -translate-y-1/2 w-3 h-3 text-green-500" />
        )}
      </div>
      {requireSelection &&
      value.trim() &&
      !selectedId &&
      !isFocused &&
      !showDropdown ? (
        <p className="mt-1 text-[0.625rem] text-red-500">
          Select an available item from search results.
        </p>
      ) : null}

      {showDropdown && (
        <div
          ref={listRef}
          id="material-search-input-listbox"
          className="absolute z-50 left-0 min-w-[420px] bg-white dark:bg-zinc-950 border border-gray-200 dark:border-zinc-800 rounded-lg shadow-lg overflow-hidden"
          style={
            openUpward
              ? { bottom: "100%", marginBottom: 4 }
              : { top: "100%", marginTop: 4 }
          }
          role="listbox"
        >
          <div className="px-2.5 py-1.5 border-b border-gray-100 dark:border-zinc-800/50">
            <span
              className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider"
              style={{ fontWeight: 500 }}
            >
              {filteredItems.length} item{filteredItems.length !== 1 ? "s" : ""}{" "}
              found
            </span>
          </div>
          <div className="max-h-[220px] overflow-y-auto">
            {filteredItems.map((item, idx) => {
              const cs =
                CATEGORY_STYLE[item.category] || CATEGORY_STYLE.Consumable;
              const isHighlighted = idx === interactionState.highlightedIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-item-index={idx}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-2 text-left transition-colors border-b border-gray-50 dark:border-zinc-800/30 last:border-0 ${
                    isHighlighted
                      ? "bg-gray-100 dark:bg-zinc-800"
                      : "hover:bg-gray-50 dark:hover:bg-zinc-900"
                  }`}
                  onClick={() => handleSelect(item)}
                  onMouseEnter={() =>
                    setInteractionState((current) => ({
                      ...current,
                      highlightedIndex: idx,
                    }))
                  }
                  role="option"
                  aria-selected={isHighlighted}
                >
                  <div
                    className="w-6 h-6 rounded flex items-center justify-center shrink-0"
                    style={{ backgroundColor: cs.bg }}
                  >
                    <Package className="w-3 h-3" style={{ color: cs.color }} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p
                      className="text-xs text-gray-900 dark:text-white truncate"
                      style={{ fontWeight: 500 }}
                    >
                      {highlightMatch(item.name, value)}
                    </p>
                    <div className="flex items-center gap-1.5 mt-0.5">
                      <Badge
                        variant="outline"
                        className="text-[0.5625rem] border-0 px-1 py-0"
                        style={{ backgroundColor: cs.bg, color: cs.color }}
                      >
                        {item.category}
                      </Badge>
                      <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                        {item.defaultUnit}
                      </span>
                      {typeof item.availableQty === "number" ? (
                        <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                          Available: {item.availableQty}
                        </span>
                      ) : null}
                      {item.usageType ? (
                        <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                          {item.usageType}
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <span
                      className="text-xs text-gray-600 dark:text-zinc-300"
                      style={{ fontWeight: 500 }}
                    >
                      ₹{item.defaultUnitCost.toLocaleString("en-IN")}
                    </span>
                    <p className="text-[0.5625rem] text-gray-400 dark:text-zinc-500">
                      per {item.defaultUnit}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
          <div className="px-2.5 py-1.5 border-t border-gray-100 dark:border-zinc-800/50 bg-gray-50 dark:bg-zinc-900/50">
            <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
              {requireSelection
                ? "Select an available item from the list"
                : "Use arrows to navigate and Enter to select"}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

function highlightMatch(text: string, query: string): React.ReactNode {
  if (!query) return text;
  const idx = text.toLowerCase().indexOf(query.toLowerCase());
  if (idx === -1) return text;
  return (
    <>
      {text.slice(0, idx)}
      <span style={{ color: "var(--brand-primary)", fontWeight: 600 }}>
        {text.slice(idx, idx + query.length)}
      </span>
      {text.slice(idx + query.length)}
    </>
  );
}
