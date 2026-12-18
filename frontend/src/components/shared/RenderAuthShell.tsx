"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Moon, Sun } from "lucide-react";
import "@/styles/auth.css";

/**
 * Wrapper for sign-in / signup pages. Follows the visitor's system colour
 * scheme by adding the app's own `dark` class, so every `dark:` style on these
 * pages applies together (no half-dark mix), on a render.com near-black canvas.
 */
export function RenderAuthShell({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const resolve = () => {
      const saved = localStorage.getItem("rt-theme");
      return saved === "dark" || (saved !== "light" && query.matches);
    };
    setDark(resolve());
    const onChange = () => setDark(resolve());
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  return (
    <div
      className={`render-app auth-render min-h-screen bg-white text-gray-900 ${
        dark ? "dark auth-dark" : ""
      } ${className}`}
    >
      <button
        type="button"
        className="auth-theme-toggle"
        aria-label="Toggle theme"
        onClick={() => {
          const next = !dark;
          localStorage.setItem("rt-theme", next ? "dark" : "light");
          setDark(next);
        }}
      >
        {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
      </button>
      {children}
    </div>
  );
}
