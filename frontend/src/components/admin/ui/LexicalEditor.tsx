"use client";

import { LexicalComposer } from "@lexical/react/LexicalComposer";
import { RichTextPlugin } from "@lexical/react/LexicalRichTextPlugin";
import { ContentEditable } from "@lexical/react/LexicalContentEditable";
import { HistoryPlugin } from "@lexical/react/LexicalHistoryPlugin";
import { OnChangePlugin } from "@lexical/react/LexicalOnChangePlugin";
import { LexicalErrorBoundary } from "@lexical/react/LexicalErrorBoundary";
import { HeadingNode, QuoteNode } from "@lexical/rich-text";
import { ListItemNode, ListNode } from "@lexical/list";
import {
  $createCodeNode,
  CodeHighlightNode,
  CodeNode,
} from "@lexical/code";
import { LinkNode } from "@lexical/link";
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  FORMAT_ELEMENT_COMMAND,
  EditorState,
} from "lexical";
import { ListPlugin } from "@lexical/react/LexicalListPlugin";
import { LinkPlugin } from "@lexical/react/LexicalLinkPlugin";
import { MarkdownShortcutPlugin } from "@lexical/react/LexicalMarkdownShortcutPlugin";
import { TablePlugin } from "@lexical/react/LexicalTablePlugin";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { $generateHtmlFromNodes, $generateNodesFromDOM } from "@lexical/html";
import { $setBlocksType } from "@lexical/selection";
import { TRANSFORMERS } from "@lexical/markdown";
import {
  INSERT_ORDERED_LIST_COMMAND,
  INSERT_UNORDERED_LIST_COMMAND,
} from "@lexical/list";
import { $createHeadingNode, $createQuoteNode } from "@lexical/rich-text";
import {
  INSERT_TABLE_COMMAND,
  TableCellNode,
  TableNode,
  TableRowNode,
} from "@lexical/table";
import { type ReactNode, useCallback, useEffect, useState, useRef } from "react";
import {
  Plus,
  Pilcrow,
  Heading1,
  Heading2,
  Heading3,
  Quote,
  List,
  ListOrdered,
  Code,
  ArrowUp,
  ArrowDown,
  Table2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  KNOWLEDGE_BASE_RENDER_CLASS,
  sanitizeKnowledgeBaseHtml,
} from "./lexical/render.config";
import ToolbarPlugin from "./lexical/ToolbarPlugin";
import {
  CodeHighlightingPlugin,
  NormalizeCodeStylesPlugin,
} from "./lexical/plugins/CodeHighlightingPlugin";
import { marked } from "marked";
import { COMMAND_PRIORITY_HIGH, PASTE_COMMAND } from "lexical";

interface LexicalEditorProps {
  onChange?: (content: string) => void;
  placeholder?: string;
  initialHtml?: string;
  insertToken?: string | null;
  onInsertHandled?: () => void;
}

// HTML Export Plugin
function HtmlExportPlugin({ onChange }: { onChange?: (html: string) => void }) {
  const [editor] = useLexicalComposerContext();

  const handleChange = (editorState: EditorState) => {
    editorState.read(() => {
      const root = $getRoot();
      const html = root.getTextContent() ? $generateHtmlFromNodes(editor, null) : "";
      onChange?.(html);
    });
  };

  return <OnChangePlugin onChange={handleChange} />;
}

function InsertTokenPlugin({
  insertToken,
  onInsertHandled,
}: {
  insertToken?: string | null;
  onInsertHandled?: () => void;
}) {
  const [editor] = useLexicalComposerContext();

  useEffect(() => {
    if (!insertToken) {
      return;
    }

    editor.update(() => {
      const selection = $getSelection();
      if ($isRangeSelection(selection)) {
        selection.insertText(insertToken);
        return;
      }

      const root = $getRoot();
      const paragraph = $createParagraphNode();
      paragraph.append($createTextNode(insertToken));
      root.append(paragraph);
    });

    onInsertHandled?.();
  }, [editor, insertToken, onInsertHandled]);

  return null;
}

function InitialHtmlPlugin({ initialHtml }: { initialHtml?: string }) {
  const [editor] = useLexicalComposerContext();
  const lastAppliedHtml = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (initialHtml === undefined || lastAppliedHtml.current === initialHtml) {
      return;
    }

    editor.update(() => {
      const root = $getRoot();
      root.clear();

      const normalizedInitialHtml = sanitizeKnowledgeBaseHtml(initialHtml);

      if (!normalizedInitialHtml.trim()) {
        return;
      }

      const parser = new DOMParser();
      const dom = parser.parseFromString(normalizedInitialHtml, "text/html");
      const nodes = $generateNodesFromDOM(editor, dom);

      if (nodes.length > 0) {
        root.append(...nodes);
      } else {
        const paragraph = $createParagraphNode();
        const fallbackText = dom.body.textContent?.trim() ?? "";
        if (fallbackText) {
          paragraph.append($createTextNode(fallbackText));
        }
        root.append(paragraph);
      }
    });

    lastAppliedHtml.current = initialHtml;
  }, [editor, initialHtml]);

  return null;
}

function ForceLtrPlugin() {
  const [editor] = useLexicalComposerContext();

  useEffect(() => {
    const rootElement = editor.getRootElement();
    if (!rootElement) {
      return;
    }

    rootElement.setAttribute("dir", "ltr");
    rootElement.style.direction = "ltr";
    rootElement.style.textAlign = "left";
    rootElement.style.unicodeBidi = "plaintext";
  }, [editor]);

  return null;
}

function MarkdownPastePlugin() {
  const [editor] = useLexicalComposerContext();

  useEffect(() => {
    return editor.registerCommand(
      PASTE_COMMAND,
      (event) => {
        if (!(event instanceof ClipboardEvent) || !event.clipboardData) {
          return false;
        }

        const plainText = event.clipboardData.getData("text/plain");

        if (!plainText.trim()) {
          return false;
        }

        if (!looksLikeMarkdown(plainText)) {
          return false;
        }

        event.preventDefault();
        const parsedHtml = marked.parse(plainText, {
          async: false,
          breaks: true,
          gfm: true,
        });

        editor.update(() => {
          const selection = $getSelection();
          if (!$isRangeSelection(selection)) {
            return;
          }

          const parser = new DOMParser();
          const dom = parser.parseFromString(
            typeof parsedHtml === "string" ? parsedHtml : plainText,
            "text/html",
          );
          const nodes = $generateNodesFromDOM(editor, dom);
          if (nodes.length === 0) {
            selection.insertText(plainText);
            return;
          }
          selection.insertNodes(nodes);
        });

        return true;
      },
      COMMAND_PRIORITY_HIGH,
    );
  }, [editor]);

  return null;
}

function FloatingBlockMenuPlugin() {
  const [editor] = useLexicalComposerContext();
  const [open, setOpen] = useState(false);
  const [buttonTop, setButtonTop] = useState<number>(12);
  const [isVisible, setIsVisible] = useState(false);

  const applyBlock = (value: string) => {
    editor.update(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) {
        return;
      }

      if (value === "paragraph") {
        $setBlocksType(selection, () => $createParagraphNode());
        return;
      }
      if (value === "h1") {
        $setBlocksType(selection, () => $createHeadingNode("h1"));
        return;
      }
      if (value === "h2") {
        $setBlocksType(selection, () => $createHeadingNode("h2"));
        return;
      }
      if (value === "h3") {
        $setBlocksType(selection, () => $createHeadingNode("h3"));
        return;
      }
      if (value === "quote") {
        $setBlocksType(selection, () => $createQuoteNode());
        return;
      }
      if (value === "code") {
        $setBlocksType(selection, () => $createCodeNode());
        return;
      }
      if (value === "ul") {
        editor.dispatchCommand(INSERT_UNORDERED_LIST_COMMAND, undefined);
        return;
      }
      if (value === "ol") {
        editor.dispatchCommand(INSERT_ORDERED_LIST_COMMAND, undefined);
        return;
      }
      if (value === "table") {
        editor.dispatchCommand(INSERT_TABLE_COMMAND, {
          rows: "3",
          columns: "3",
          includeHeaders: true,
        });
        return;
      }
      if (value === "align-left") {
        editor.dispatchCommand(FORMAT_ELEMENT_COMMAND, "left");
      }
    });
    setOpen(false);
  };

  const moveCurrentBlock = (direction: "up" | "down") => {
    editor.update(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) {
        return;
      }
      const currentBlock = selection.anchor.getNode().getTopLevelElementOrThrow();
      if (direction === "up") {
        const previousSibling = currentBlock.getPreviousSibling();
        if (previousSibling) {
          previousSibling.insertBefore(currentBlock);
        }
        return;
      }
      const nextSibling = currentBlock.getNextSibling();
      if (nextSibling) {
        nextSibling.insertAfter(currentBlock);
      }
    });
    setOpen(false);
  };

  const updateButtonPosition = useCallback(() => {
    const rootElement = editor.getRootElement();
    if (!rootElement) {
      setIsVisible(false);
      return;
    }

    editor.getEditorState().read(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) {
        setIsVisible(false);
        return;
      }

      const topLevelNode = selection.anchor.getNode().getTopLevelElementOrThrow();
      const blockElement = editor.getElementByKey(topLevelNode.getKey());
      if (!blockElement) {
        setIsVisible(false);
        return;
      }

      const rootRect = rootElement.getBoundingClientRect();
      const blockRect = blockElement.getBoundingClientRect();
      const top = blockRect.top - rootRect.top + rootElement.scrollTop + 2;
      setButtonTop(top);
      setIsVisible(true);
    });
  }, [editor]);

  useEffect(() => {
    let rafId: number | null = null;
    const unregisterUpdate = editor.registerUpdateListener(() => {
      updateButtonPosition();
    });

    const rootElement = editor.getRootElement();
    if (rootElement) {
      rootElement.addEventListener("scroll", updateButtonPosition, { passive: true });
    }
    window.addEventListener("resize", updateButtonPosition);
    rafId = window.requestAnimationFrame(updateButtonPosition);

    return () => {
      unregisterUpdate();
      if (rootElement) {
        rootElement.removeEventListener("scroll", updateButtonPosition);
      }
      window.removeEventListener("resize", updateButtonPosition);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [editor, updateButtonPosition]);

  const options: Array<{ value: string; label: string; icon: ReactNode }> = [
    { value: "paragraph", label: "Paragraph", icon: <Pilcrow className="h-4 w-4" /> },
    { value: "h1", label: "Heading 1", icon: <Heading1 className="h-4 w-4" /> },
    { value: "h2", label: "Heading 2", icon: <Heading2 className="h-4 w-4" /> },
    { value: "h3", label: "Heading 3", icon: <Heading3 className="h-4 w-4" /> },
    { value: "quote", label: "Quote", icon: <Quote className="h-4 w-4" /> },
    { value: "table", label: "Table", icon: <Table2 className="h-4 w-4" /> },
    { value: "ul", label: "Bullet List", icon: <List className="h-4 w-4" /> },
    { value: "ol", label: "Numbered List", icon: <ListOrdered className="h-4 w-4" /> },
    { value: "code", label: "Code Block", icon: <Code className="h-4 w-4" /> },
  ];

  return (
    <div
      className={`absolute left-2 z-20 transition-opacity ${
        isVisible ? "opacity-100 group-hover:opacity-100" : "opacity-0"
      }`}
      style={{ top: `${buttonTop}px` }}
    >
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-7 w-7 rounded-full bg-white dark:bg-zinc-900"
          >
            <Plus className="h-4 w-4" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" side="right" className="w-[250px] p-0">
          <Command>
            <CommandInput placeholder="Filter blocks..." />
            <CommandList>
              <CommandEmpty>No blocks found.</CommandEmpty>
              <CommandGroup>
                <CommandItem
                  value="move-up"
                  onSelect={() => moveCurrentBlock("up")}
                >
                  <ArrowUp className="h-4 w-4" />
                  <span>Move Up</span>
                </CommandItem>
                <CommandItem
                  value="move-down"
                  onSelect={() => moveCurrentBlock("down")}
                >
                  <ArrowDown className="h-4 w-4" />
                  <span>Move Down</span>
                </CommandItem>
                {options.map((option) => (
                  <CommandItem
                    key={option.value}
                    value={`${option.label} ${option.value}`}
                    onSelect={() => applyBlock(option.value)}
                  >
                    {option.icon}
                    <span>{option.label}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
}

function looksLikeMarkdown(value: string): boolean {
  const text = value.trim();
  if (!text) {
    return false;
  }

  const lines = text.split(/\r?\n/);
  const hasHeading = lines.some((line) => /^#{1,6}\s/.test(line));
  const hasList = lines.some((line) => /^\s*([-*+]|\d+\.)\s+/.test(line));
  const hasQuote = lines.some((line) => /^\s*>\s+/.test(line));
  const hasFence = /```[\s\S]*```/.test(text);
  const hasInlineCode = /`[^`]+`/.test(text);
  const hasLink = /\[[^\]]+\]\([^)]+\)/.test(text);
  const hasTable =
    lines.some((line) => /\|/.test(line)) &&
    lines.some((line) => /^\s*\|?[-: ]+\|[-|: ]+\|?\s*$/.test(line));

  return hasHeading || hasList || hasQuote || hasFence || hasInlineCode || hasLink || hasTable;
}

export function LexicalEditor({
  onChange,
  placeholder = "Start writing...",
  initialHtml,
  insertToken,
  onInsertHandled,
}: LexicalEditorProps) {
  const editorConfig = {
    namespace: "CMSEditor",
    theme: {
      paragraph: "mb-3 leading-7",
      heading: {
        h1: "text-3xl font-bold mt-7 mb-4 leading-tight",
        h2: "text-2xl font-bold mt-6 mb-3 leading-tight",
        h3: "text-xl font-semibold mt-5 mb-2 leading-snug",
      },
      list: {
        nested: {
          listitem: "list-none my-1",
        },
        ol: "list-decimal ml-6 my-3 space-y-1",
        ul: "list-disc ml-6 my-3 space-y-1",
        listitem: "pl-1",
      },
      text: {
        bold: "font-bold",
        italic: "italic",
        underline: "underline",
        strikethrough: "line-through",
        code: "bg-zinc-200 text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100 px-1.5 py-0.5 rounded font-mono text-[0.9em]",
      },
      code: "kb-editor-code bg-gradient-to-b from-zinc-950 to-black text-zinc-100 p-4 rounded-xl font-mono text-[0.8125rem] leading-6 block my-5 border border-zinc-800 shadow-[0_8px_24px_rgba(0,0,0,0.28)] whitespace-pre overflow-x-auto",
      codeHighlight: {
        atrule: "token keyword",
        attr: "token attr-name",
        boolean: "token boolean",
        builtin: "token builtin",
        cdata: "token comment",
        char: "token string",
        class: "token class-name",
        "class-name": "token class-name",
        comment: "token comment",
        constant: "token constant",
        deleted: "token deleted",
        doctype: "token doctype",
        entity: "token entity",
        function: "token function",
        important: "token important",
        inserted: "token inserted",
        keyword: "token keyword",
        namespace: "token namespace",
        number: "token number",
        operator: "token operator",
        prolog: "token comment",
        property: "token property",
        punctuation: "token punctuation",
        regex: "token regex",
        selector: "token selector",
        string: "token string",
        symbol: "token symbol",
        tag: "token tag",
        url: "token url",
        variable: "token variable",
      },
      quote: "border-l-4 border-zinc-400 dark:border-zinc-600 pl-4 italic my-4 text-zinc-700 dark:text-zinc-300",
      link: "text-[var(--brand-primary)] underline hover:text-[#1d7a9a] cursor-pointer",
      table: "w-full border-collapse my-4 text-sm",
      tableCell:
        "border border-gray-300 dark:border-zinc-700 px-3 py-2 align-top",
      tableCellHeader:
        "border border-gray-300 dark:border-zinc-700 bg-gray-100 dark:bg-zinc-800 px-3 py-2 text-left font-semibold align-top",
      tableSelection: "outline outline-2 outline-[var(--brand-primary)]",
    },
    onError: () => {},
    nodes: [
      HeadingNode,
      QuoteNode,
      ListNode,
      ListItemNode,
      CodeNode,
      CodeHighlightNode,
      LinkNode,
      TableNode,
      TableRowNode,
      TableCellNode,
    ],
  };

  return (
    <LexicalComposer initialConfig={editorConfig}>
      <div
        dir="ltr"
        className="group relative border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-zinc-900"
      >
        <ToolbarPlugin />
        <div className="relative">
          <FloatingBlockMenuPlugin />
          <RichTextPlugin
            contentEditable={
              <ContentEditable
                className={`${KNOWLEDGE_BASE_RENDER_CLASS} min-h-[220px] overflow-x-hidden p-4 pl-12 outline-none text-left`}
              />
            }
            placeholder={
              <div className="absolute top-4 left-4 text-sm text-gray-400 dark:text-zinc-500 pointer-events-none text-left">
                {placeholder}
              </div>
            }
            ErrorBoundary={LexicalErrorBoundary}
          />
          <HtmlExportPlugin onChange={onChange} />
          <InitialHtmlPlugin initialHtml={initialHtml} />
          <InsertTokenPlugin
            insertToken={insertToken}
            onInsertHandled={onInsertHandled}
          />
          <ForceLtrPlugin />
          <HistoryPlugin />
          <ListPlugin />
          <LinkPlugin />
          <CodeHighlightingPlugin />
          <NormalizeCodeStylesPlugin />
          <TablePlugin hasCellMerge hasCellBackgroundColor hasTabHandler />
          <MarkdownShortcutPlugin transformers={TRANSFORMERS} />
          <MarkdownPastePlugin />
        </div>
      </div>
    </LexicalComposer>
  );
}
