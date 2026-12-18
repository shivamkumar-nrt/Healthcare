"use client";

/* eslint-disable react-hooks/set-state-in-effect */
// @ts-nocheck
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Search, Wrench } from "lucide-react";
import {
  DEFAULT_MATERIAL_SEARCH_STATE,
  reduceMaterialSearchState,
  shouldAppendSearchRowOnEnter,
  shouldRequestRemoteSuggestions,
} from "./material-search.helpers";

interface EquipmentSearchInputProps {
  value: string;
  onChange: (value: string) => void;
  onSelect: (item: { id?: string; label: string }) => void;
  loadSuggestions?: (query: string) => Promise<
    Array<{
      id?: string;
      label: string;
    }>
  >;
  onEnterNewItem?: () => void;
  placeholder?: string;
  className?: string;
  requireSelection?: boolean;
  selectedId?: string;
}

type EquipmentSuggestion = {
  id?: string;
  label: string;
};

export function EquipmentSearchInput({
  value,
  onChange,
  onSelect,
  loadSuggestions,
  onEnterNewItem,
  placeholder = "Search equipment...",
  className = "",
  requireSelection = false,
  selectedId = "",
}: EquipmentSearchInputProps) {
  const [interactionState, setInteractionState] = useState(
    DEFAULT_MATERIAL_SEARCH_STATE,
  );
  const { isFocused, isOpen } = interactionState;
  const [openUpward, setOpenUpward] = useState(false);
  const [suggestions, setSuggestions] = useState<EquipmentSuggestion[]>([]);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!loadSuggestions) {
      return;
    }

    const query = value.trim();
    if (!query) {
      setSuggestions([]);
      setInteractionState((current) =>
        reduceMaterialSearchState(current, {
          type: "suggestions-updated",
          query,
          hasSuggestions: false,
        }),
      );
      return;
    }

    if (!shouldRequestRemoteSuggestions({ isFocused, isOpen, highlightedIndex: -1 }, query)) {
      return;
    }

    let isCancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const items = await loadSuggestions(query);
        if (isCancelled) {
          return;
        }

        setSuggestions(items);
        setInteractionState((current) =>
          reduceMaterialSearchState(current, {
            type: "suggestions-updated",
            query,
            hasSuggestions: items.length > 0,
          }),
        );
      } catch {
        if (!isCancelled) {
          setSuggestions([]);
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

  const filteredItems = useMemo(() => suggestions, [suggestions]);

  useEffect(() => {
    if (interactionState.highlightedIndex >= 0 && listRef.current) {
      const items = listRef.current.querySelectorAll("[data-item-index]");
      items[interactionState.highlightedIndex]?.scrollIntoView({
        block: "nearest",
      });
    }
  }, [interactionState.highlightedIndex]);

  useEffect(() => {
    const handler = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setInteractionState((current) =>
          reduceMaterialSearchState(current, { type: "outside-click" }),
        );
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const handleSelect = (item: EquipmentSuggestion) => {
    onSelect(item);
    setInteractionState((current) =>
      reduceMaterialSearchState(current, { type: "select" }),
    );
    inputRef.current?.focus();
  };

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (!interactionState.isOpen || filteredItems.length === 0) {
      if (
        event.key === "Enter" &&
        onEnterNewItem &&
        shouldAppendSearchRowOnEnter(interactionState, value, filteredItems.length)
      ) {
        event.preventDefault();
        onEnterNewItem();
        return;
      }

      if (
        event.key === "ArrowDown" &&
        value.length > 0 &&
        filteredItems.length > 0
      ) {
        setInteractionState((current) =>
          reduceMaterialSearchState(current, { type: "open-with-highlight" }),
        );
        event.preventDefault();
      }
      return;
    }

    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        setInteractionState((current) =>
          reduceMaterialSearchState(current, {
            type: "move-highlight",
            direction: "next",
            itemCount: filteredItems.length,
          }),
        );
        break;
      case "ArrowUp":
        event.preventDefault();
        setInteractionState((current) =>
          reduceMaterialSearchState(current, {
            type: "move-highlight",
            direction: "previous",
            itemCount: filteredItems.length,
          }),
        );
        break;
      case "Enter":
        event.preventDefault();
        if (
          interactionState.highlightedIndex >= 0 &&
          interactionState.highlightedIndex < filteredItems.length
        ) {
          handleSelect(filteredItems[interactionState.highlightedIndex]);
          break;
        }
        if (
          onEnterNewItem &&
          shouldAppendSearchRowOnEnter(interactionState, value, filteredItems.length)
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
  const isExactMatch =
    !requireSelection &&
    filteredItems.some((item) => item.label.toLowerCase() === value.toLowerCase());

  useEffect(() => {
    if (showDropdown && containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      const dropdownHeight = 280;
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
          onChange={(event) => {
            onChange(event.target.value);
            setInteractionState((current) =>
              reduceMaterialSearchState(current, {
                type: "input-change",
                query: event.target.value,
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
          aria-controls={showDropdown ? "equipment-search-input-listbox" : undefined}
          aria-expanded={showDropdown}
          aria-autocomplete="list"
        />
        {selectedId || isExactMatch ? (
          <Check className="absolute right-2 top-1/2 -translate-y-1/2 w-3 h-3 text-green-500" />
        ) : null}
      </div>
      {requireSelection && value.trim() && !selectedId && !isFocused && !showDropdown ? (
        <p className="mt-1 text-[0.625rem] text-red-500">
          Select available equipment from search results.
        </p>
      ) : null}

      {showDropdown ? (
        <div
          ref={listRef}
          id="equipment-search-input-listbox"
          className="absolute z-50 left-0 min-w-[320px] bg-white dark:bg-zinc-950 border border-gray-200 dark:border-zinc-800 rounded-lg shadow-lg overflow-hidden"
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
              {filteredItems.length} item{filteredItems.length !== 1 ? "s" : ""} found
            </span>
          </div>
          <div className="max-h-[220px] overflow-y-auto">
            {filteredItems.map((item, idx) => {
              const isHighlighted = idx === interactionState.highlightedIndex;
              return (
                <button
                  key={`${item.id ?? item.label}-${idx}`}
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
                  <div className="w-6 h-6 rounded flex items-center justify-center shrink-0 bg-[color-mix(in srgb, var(--brand-primary) 12%, transparent)]">
                    <Wrench className="w-3 h-3 text-[var(--brand-primary)]" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p
                      className="text-xs text-gray-900 dark:text-white truncate"
                      style={{ fontWeight: 500 }}
                    >
                      {highlightMatch(item.label, value)}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
          <div className="px-2.5 py-1.5 border-t border-gray-100 dark:border-zinc-800/50 bg-gray-50 dark:bg-zinc-900/50">
            <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
              {requireSelection
                ? "Select available equipment from the list"
                : "Use search to pick existing equipment or type a custom label"}
            </span>
          </div>
        </div>
      ) : null}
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
