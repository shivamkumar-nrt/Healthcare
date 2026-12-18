"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  ReactNode,
} from "react";
import {
  DEFAULT_FAVICON_URL,
  DEFAULT_LOGO_URL,
  resolveBrandFavicon,
  resolveBrandLogo,
} from "@/lib/brand-assets";
import { BRAND_FALLBACK } from "@/lib/brand-colors";

type Theme = "dark" | "light";

interface ThemeContextType {
  theme: Theme;
  primaryColor: string;
  setPrimaryColor: (color: string) => void;
  secondaryColor: string;
  setSecondaryColor: (color: string) => void;
  accentColor: string;
  setAccentColor: (color: string) => void;
  appName: string;
  logoUrl: string;
  faviconUrl: string;
  currencySymbol: string;
  setCurrencySymbol: (value: string) => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

// Helper function to adjust color brightness
const adjustColor = (color: string, amount: number): string => {
  const hex = color.replace("#", "");
  const num = parseInt(hex, 16);
  const r = Math.max(0, Math.min(255, (num >> 16) + amount));
  const g = Math.max(0, Math.min(255, ((num >> 8) & 0x00ff) + amount));
  const b = Math.max(0, Math.min(255, (num & 0x0000ff) + amount));
  return `#${(0x1000000 + r * 0x10000 + g * 0x100 + b).toString(16).slice(1)}`;
};

/**
 * Points the tab at the clinic's favicon.
 *
 * The document's icon links are written from the route's metadata, which is
 * rendered once and does not re-run on a client navigation or when the settings
 * page saves — so the tab would keep the old icon until someone hard-reloaded.
 * Rewriting the links here makes "saved" and "shown" the same moment.
 */
const applyFaviconLinks = (rel: string, href: string): void => {
  const links = document.head.querySelectorAll<HTMLLinkElement>(
    `link[rel="${rel}"]`,
  );
  if (links.length === 0) {
    const link = document.createElement("link");
    link.rel = rel;
    link.setAttribute("href", href);
    document.head.appendChild(link);
    return;
  }
  // Compared through the attribute, not `.href`, which resolves to an absolute
  // URL and would never match the path the settings store holds.
  links.forEach((link) => {
    if (link.getAttribute("href") !== href) {
      link.setAttribute("href", href);
    }
  });
};

/**
 * Reads a brand colour. The value the server rendered for this tenant always
 * wins — it is what the clinic saved in its settings — and the copy this
 * device last saw is only a stand-in when the server sent nothing. Preferring
 * the stored copy kept a device on an old palette after the clinic changed it.
 */
const readStoredColour = (
  key: string,
  initial: string | undefined,
  fallback: string,
): string => {
  if (initial) {
    return initial;
  }
  if (typeof window !== "undefined") {
    return localStorage.getItem(key) || fallback;
  }
  return fallback;
};

export function ThemeProvider({
  children,
  initialPrimaryColor,
  initialSecondaryColor,
  initialAccentColor,
  initialAppName = "Klinivate EMR",
  initialLogoUrl = DEFAULT_LOGO_URL,
  initialFaviconUrl = DEFAULT_FAVICON_URL,
  initialCurrencySymbol = "\u20B9",
}: {
  children: ReactNode;
  initialPrimaryColor?: string;
  initialSecondaryColor?: string;
  initialAccentColor?: string;
  initialAppName?: string;
  initialLogoUrl?: string;
  initialFaviconUrl?: string;
  initialCurrencySymbol?: string;
}) {
  // Light only (user request, 05-11-2026): the dark theme toggle was removed.
  const theme: Theme = "light";
  const [primaryColor, setPrimaryColor] = useState<string>(() =>
    readStoredColour("primaryColor", initialPrimaryColor, BRAND_FALLBACK.primary),
  );
  const [secondaryColor, setSecondaryColor] = useState<string>(() =>
    readStoredColour("secondaryColor", initialSecondaryColor, BRAND_FALLBACK.secondary),
  );
  const [accentColor, setAccentColor] = useState<string>(() =>
    readStoredColour("accentColor", initialAccentColor, BRAND_FALLBACK.accent),
  );
  const [currencySymbol, setCurrencySymbol] = useState<string>(
    (() => {
      if (typeof window !== "undefined") {
        const stored = localStorage.getItem("currencySymbol");
        if (stored === "Rs.") {
          return "₹";
        }
        return stored || initialCurrencySymbol || "\u20B9";
      }
      return initialCurrencySymbol || "\u20B9";
    })(),
  );

  // A dark choice saved before the toggle went is overwritten, so nobody is
  // left in a dark screen with no way out.
  useEffect(() => {
    localStorage.setItem("theme", "light");
    document.documentElement.classList.remove("dark");
    document.documentElement.classList.add("light");
  }, []);

  // A saved palette reaches the layout again through `router.refresh()`; adopt
  // it so every open screen repaints without a hard reload.
  const serverPalette = `${initialPrimaryColor}|${initialSecondaryColor}|${initialAccentColor}`;
  const [adoptedPalette, setAdoptedPalette] = useState(serverPalette);
  if (adoptedPalette !== serverPalette) {
    setAdoptedPalette(serverPalette);
    if (initialPrimaryColor) setPrimaryColor(initialPrimaryColor);
    if (initialSecondaryColor) setSecondaryColor(initialSecondaryColor);
    if (initialAccentColor) setAccentColor(initialAccentColor);
  }

  useEffect(() => {
    localStorage.setItem("primaryColor", primaryColor);
    document.documentElement.style.setProperty("--brand-primary", primaryColor);
    const hoverColor = adjustColor(primaryColor, -20);
    document.documentElement.style.setProperty(
      "--brand-primary-hover",
      hoverColor,
    );
  }, [primaryColor]);

  // Secondary and accent drive every derived token in globals.css, so setting
  // the variables here is all that is needed for a colour change to propagate.
  useEffect(() => {
    localStorage.setItem("secondaryColor", secondaryColor);
    document.documentElement.style.setProperty(
      "--brand-secondary",
      secondaryColor,
    );
    document.documentElement.style.setProperty(
      "--brand-secondary-hover",
      adjustColor(secondaryColor, -20),
    );
  }, [secondaryColor]);

  useEffect(() => {
    localStorage.setItem("accentColor", accentColor);
    document.documentElement.style.setProperty("--brand-accent", accentColor);
  }, [accentColor]);

  useEffect(() => {
    localStorage.setItem("currencySymbol", currencySymbol);
  }, [currencySymbol]);

  const faviconUrl = resolveBrandFavicon(initialFaviconUrl);
  useEffect(() => {
    applyFaviconLinks("icon", faviconUrl);
    applyFaviconLinks("apple-touch-icon", faviconUrl);
  }, [faviconUrl]);

  return (
    <ThemeContext.Provider
      value={{
        theme,
        primaryColor,
        setPrimaryColor,
        secondaryColor,
        setSecondaryColor,
        accentColor,
        setAccentColor,
        appName: initialAppName,
        // Resolved here rather than at each call site, so no screen has to know
        // what a clinic without its own logo should fall back to.
        logoUrl: resolveBrandLogo(initialLogoUrl),
        faviconUrl,
        currencySymbol,
        setCurrencySymbol,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (context === undefined) {
    throw new Error("useTheme must be used within a ThemeProvider");
  }
  return context;
}
