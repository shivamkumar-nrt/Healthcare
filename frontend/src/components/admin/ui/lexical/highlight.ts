import hljs from "highlight.js/lib/core";
import typescript from "highlight.js/lib/languages/typescript";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import bash from "highlight.js/lib/languages/bash";
import sql from "highlight.js/lib/languages/sql";
import xml from "highlight.js/lib/languages/xml";
import css from "highlight.js/lib/languages/css";
import python from "highlight.js/lib/languages/python";
import go from "highlight.js/lib/languages/go";

function registerLanguage(name: string, language: Parameters<typeof hljs.registerLanguage>[1]) {
  if (!hljs.getLanguage(name)) {
    hljs.registerLanguage(name, language);
  }
}

registerLanguage("typescript", typescript);
registerLanguage("ts", typescript);
registerLanguage("javascript", javascript);
registerLanguage("js", javascript);
registerLanguage("json", json);
registerLanguage("bash", bash);
registerLanguage("sh", bash);
registerLanguage("sql", sql);
registerLanguage("html", xml);
registerLanguage("xml", xml);
registerLanguage("css", css);
registerLanguage("python", python);
registerLanguage("py", python);
registerLanguage("go", go);

export function highlightCodeBlocks(root: HTMLElement): void {
  const inlineCandidates = root.querySelectorAll("p > code, div > code, li > code");
  inlineCandidates.forEach((node) => {
    const code = node as HTMLElement;
    const parent = code.parentElement;
    if (!parent || parent.tagName === "PRE") {
      return;
    }

    const text = code.textContent ?? "";
    const isLikelyBlock = text.includes("\n") || text.length > 120;
    const parentHasOnlyCode = parent.children.length === 1 && parent.textContent === text;
    if (!isLikelyBlock || !parentHasOnlyCode) {
      return;
    }

    const pre = document.createElement("pre");
    pre.className =
      "bg-zinc-950 text-zinc-100 p-4 rounded-md font-mono text-sm leading-6 my-4 border border-zinc-800 overflow-x-auto whitespace-pre-wrap";
    const newCode = document.createElement("code");
    newCode.textContent = text;
    pre.appendChild(newCode);
    parent.replaceWith(pre);
  });

  const codeBlocks = root.querySelectorAll("pre code, code[class*='language-']");
  codeBlocks.forEach((block) => {
    const codeElement = block as HTMLElement;
    const rawCode = codeElement.textContent ?? "";
    if (!rawCode.trim()) {
      return;
    }

    const className = codeElement.className || codeElement.parentElement?.className || "";
    const languageMatch = className.match(/language-([a-z0-9_+-]+)/i);
    const requestedLanguage = languageMatch?.[1]?.toLowerCase();

    let result:
      | ReturnType<typeof hljs.highlight>
      | ReturnType<typeof hljs.highlightAuto>;
    if (requestedLanguage && hljs.getLanguage(requestedLanguage)) {
      result = hljs.highlight(rawCode, {
        language: requestedLanguage,
        ignoreIllegals: true,
      });
    } else {
      result = hljs.highlightAuto(rawCode);
    }

    codeElement.innerHTML = result.value;
    codeElement.classList.add("hljs");
    if (result.language) {
      codeElement.classList.add(`language-${result.language}`);
    }

    const pre = codeElement.closest("pre");
    if (!pre) {
      return;
    }

    enhanceCodeBlock(pre, codeElement, result.language ?? requestedLanguage ?? "text", rawCode);
  });
}

function enhanceCodeBlock(
  pre: HTMLElement,
  codeElement: HTMLElement,
  language: string,
  rawCode: string,
): void {
  if (pre.dataset.kbCodeEnhanced === "1") {
    const langNode = pre.previousElementSibling?.querySelector(".kb-code-language");
    if (langNode) {
      langNode.textContent = language.toUpperCase();
    }
    return;
  }

  const header = document.createElement("div");
  header.className =
    "flex items-center justify-between rounded-t-xl border border-zinc-800 border-b-0 bg-zinc-900 px-3 py-2 font-mono text-[0.6875rem] tracking-wide text-zinc-300";

  const languageNode = document.createElement("span");
  languageNode.className = "kb-code-language";
  languageNode.textContent = language.toUpperCase();

  const copyButton = document.createElement("button");
  copyButton.type = "button";
  copyButton.className =
    "rounded border border-zinc-700 px-2 py-0.5 text-[0.625rem] uppercase tracking-wide text-zinc-300 hover:bg-zinc-800";
  copyButton.textContent = "Copy";
  copyButton.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(rawCode);
      copyButton.textContent = "Copied";
      window.setTimeout(() => {
        copyButton.textContent = "Copy";
      }, 1200);
    } catch {
      copyButton.textContent = "Failed";
      window.setTimeout(() => {
        copyButton.textContent = "Copy";
      }, 1200);
    }
  });

  header.appendChild(languageNode);
  header.appendChild(copyButton);

  pre.classList.remove("rounded-xl");
  pre.classList.add("rounded-b-xl", "rounded-t-none", "mt-0", "mb-5");

  pre.parentElement?.insertBefore(header, pre);
  pre.dataset.kbCodeEnhanced = "1";
  codeElement.dataset.kbCodeLanguage = language;
}
