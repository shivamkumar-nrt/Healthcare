"use client";

/* eslint-disable react-hooks/set-state-in-effect */
// @ts-nocheck
import { Check, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  DEFAULT_MATERIAL_SEARCH_STATE,
  reduceMaterialSearchState,
  shouldAppendSearchRowOnEnter,
  shouldRequestRemoteSuggestions,
} from "./material-search.helpers";

type NamedMasterSuggestion = {
  id?: string;
  name: string;
  description?: string | null;
};

export function NamedMedicalMasterSearchInput({
  value,
  onChange,
  onSelect,
  loadSuggestions,
  onEnterNewItem,
  placeholder,
  className = "",
}: {
  value: string;
  onChange: (value: string) => void;
  onSelect: (item: NamedMasterSuggestion) => void;
  loadSuggestions: (query: string) => Promise<NamedMasterSuggestion[]>;
  onEnterNewItem?: () => void;
  placeholder: string;
  className?: string;
}) {
  const [interactionState, setInteractionState] = useState(
    DEFAULT_MATERIAL_SEARCH_STATE,
  );
  const { isFocused, isOpen } = interactionState;
  const [openUpward, setOpenUpward] = useState(false);
  const [suggestions, setSuggestions] = useState<NamedMasterSuggestion[]>([]);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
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
        if (isCancelled) return;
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

  const handleSelect = (item: NamedMasterSuggestion) => {
    onSelect(item);
    onChange(item.name);
    setInteractionState((current) =>
      reduceMaterialSearchState(current, { type: "select" }),
    );
    inputRef.current?.focus();
  };

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (!interactionState.isOpen || suggestions.length === 0) {
      if (
        event.key === "Enter" &&
        onEnterNewItem &&
        shouldAppendSearchRowOnEnter(interactionState, value, suggestions.length)
      ) {
        event.preventDefault();
        onEnterNewItem();
        return;
      }

      if (
        event.key === "ArrowDown" &&
        value.length > 0 &&
        suggestions.length > 0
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
            itemCount: suggestions.length,
          }),
        );
        break;
      case "ArrowUp":
        event.preventDefault();
        setInteractionState((current) =>
          reduceMaterialSearchState(current, {
            type: "move-highlight",
            direction: "previous",
            itemCount: suggestions.length,
          }),
        );
        break;
      case "Enter":
        event.preventDefault();
        if (
          interactionState.highlightedIndex >= 0 &&
          interactionState.highlightedIndex < suggestions.length
        ) {
          handleSelect(suggestions[interactionState.highlightedIndex]);
          break;
        }
        if (
          onEnterNewItem &&
          shouldAppendSearchRowOnEnter(interactionState, value, suggestions.length)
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

  const showDropdown = interactionState.isOpen && suggestions.length > 0;
  const isExactMatch = suggestions.some(
    (item) => item.name.toLowerCase() === value.toLowerCase(),
  );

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
                hasSuggestions: suggestions.length > 0,
                isExactMatch,
              }),
            );
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className="flex h-8 w-full rounded-md border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black pl-7 pr-3 py-1 text-xs text-gray-900 dark:text-white placeholder:text-gray-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-1 focus:ring-[var(--brand-primary)] focus:border-[var(--brand-primary)] transition-colors"
          autoComplete="off"
        />
        {isExactMatch ? (
          <Check className="absolute right-2 top-1/2 -translate-y-1/2 w-3 h-3 text-green-500" />
        ) : null}
      </div>

      {showDropdown ? (
        <div
          ref={listRef}
          className="absolute z-50 left-0 min-w-[360px] bg-white dark:bg-zinc-950 border border-gray-200 dark:border-zinc-800 rounded-lg shadow-lg overflow-hidden"
          style={
            openUpward
              ? { bottom: "100%", marginBottom: 4 }
              : { top: "100%", marginTop: 4 }
          }
        >
          <div className="max-h-[220px] overflow-y-auto">
            {suggestions.map((item, idx) => {
              const isHighlighted = idx === interactionState.highlightedIndex;
              return (
                <button
                  key={`${item.id ?? item.name}-${idx}`}
                  type="button"
                  data-item-index={idx}
                  className={`w-full px-3 py-2 text-left border-b border-gray-50 dark:border-zinc-800/30 last:border-0 ${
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
                >
                  <p className="text-xs text-gray-900 dark:text-white truncate" style={{ fontWeight: 500 }}>
                    {item.name}
                  </p>
                  {item.description ? (
                    <p className="text-[0.625rem] text-gray-500 dark:text-zinc-400 truncate mt-0.5">
                      {item.description}
                    </p>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
