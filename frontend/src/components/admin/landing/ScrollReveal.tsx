"use client";

import { useEffect } from "react";

/**
 * Render-style scroll reveal: every section below the fold rises and fades in
 * once as it enters the viewport. Sections already on screen at load are left
 * alone, so there is no flash, and nothing is hidden until this has run.
 */
export function ScrollReveal({ selector = "main section" }: { selector?: string }) {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const section = entry.target as HTMLElement;
          section.dataset.reveal = "in";
          // Cards in a grid rise one after another, as on render.com.
          section
            .querySelectorAll<HTMLElement>(".grid > *, ul.grid > li")
            .forEach((child, i) => {
              child.style.setProperty("--i", String(Math.min(i, 6)));
              child.dataset.stagger = "";
            });
          io.unobserve(entry.target);
        }
      },
      { threshold: 0, rootMargin: "0px 0px 14% 0px" },
    );

    // Render's per-character heading reveal ("burn"): split a plain-text h2 into
    // words/characters and let each lift, sharpen and fade in on its own beat.
    const burnIo = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          (entry.target as HTMLElement).dataset.burn = "in";
          burnIo.unobserve(entry.target);
        }
      },
      { threshold: 0, rootMargin: "0px 0px 10% 0px" },
    );
    const burned = new WeakSet<Element>();
    const burn = () => {
      document.querySelectorAll<HTMLElement>(".render-theme main h2").forEach((h) => {
        if (burned.has(h)) return;
        burned.add(h);
        if (h.childNodes.length !== 1 || h.firstChild?.nodeType !== Node.TEXT_NODE) return;
        const text = h.textContent ?? "";
        if (!text.trim()) return;
        const frag = document.createDocumentFragment();
        let c = 0;
        text.split(/(\s+)/).forEach((part) => {
          if (/^\s+$/.test(part)) {
            frag.append(" ");
            return;
          }
          const word = document.createElement("span");
          word.className = "burn__word";
          word.setAttribute("aria-hidden", "true");
          for (const ch of part) {
            const el = document.createElement("span");
            el.className = "burn__char";
            el.style.setProperty("--c", String(c++));
            el.textContent = ch;
            word.append(el);
          }
          frag.append(word);
        });
        h.setAttribute("aria-label", text);
        h.replaceChildren(frag);
        if (h.getBoundingClientRect().top < window.innerHeight * 0.9) {
          h.dataset.burn = "in";
        } else {
          h.dataset.burn = "pending";
          burnIo.observe(h);
        }
      });
    };

    // Infinite CSS animations keep costing paint time while offscreen; pause
    // them for sections that are not near the viewport.
    const pauseIo = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          (entry.target as HTMLElement).toggleAttribute(
            "data-offscreen",
            !entry.isIntersecting,
          );
        }
      },
      { rootMargin: "160px 0px" },
    );

    const seen = new WeakSet<Element>();
    const scan = () => {
      document.querySelectorAll<HTMLElement>(selector).forEach((el) => {
        if (seen.has(el)) return;
        seen.add(el);
        pauseIo.observe(el);
        if (el.getBoundingClientRect().top < window.innerHeight * 0.9) return;
        el.dataset.reveal = "pending";
        io.observe(el);
      });
    };
    scan();
    burn();
    // Pages stream in and change on navigation; pick up new sections.
    const mo = new MutationObserver(() => {
      scan();
      burn();
    });
    mo.observe(document.body, { childList: true, subtree: true });
    return () => {
      io.disconnect();
      burnIo.disconnect();
      pauseIo.disconnect();
      mo.disconnect();
    };
  }, [selector]);

  return null;
}
