"use client";

import { useEffect } from "react";
import "@/styles/public-site.css";

/** Scroll reveal for below-the-fold sections of public pages (.rd-reveal -> data-in). */
export function PublicReveal({ selector = "main section" }: { selector?: string }) {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          (e.target as HTMLElement).setAttribute("data-in", "");
          io.unobserve(e.target);
        }
      },
      { threshold: 0.05, rootMargin: "0px 0px -6% 0px" },
    );
    const els = Array.from(document.querySelectorAll<HTMLElement>(selector)).filter(
      (el) => el.getBoundingClientRect().top > window.innerHeight * 0.9,
    );
    els.forEach((el) => {
      el.classList.add("ps-reveal");
      io.observe(el);
    });
    return () => {
      io.disconnect();
      els.forEach((el) => {
        el.classList.remove("ps-reveal");
        el.removeAttribute("data-in");
      });
    };
  }, [selector]);
  return null;
}
