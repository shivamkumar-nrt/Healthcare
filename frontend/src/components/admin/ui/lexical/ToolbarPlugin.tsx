import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import {
  $createParagraphNode,
  $getSelection,
  $isRangeSelection,
  FORMAT_ELEMENT_COMMAND,
  FORMAT_TEXT_COMMAND,
  REDO_COMMAND,
  UNDO_COMMAND,
} from "lexical";
import {
  $getSelectionStyleValueForProperty,
  $patchStyleText,
  $setBlocksType,
} from "@lexical/selection";
import {
  $createHeadingNode,
  $createQuoteNode,
  HeadingTagType,
} from "@lexical/rich-text";
import {
  $createCodeNode,
  $isCodeNode,
  getCodeLanguages,
  getLanguageFriendlyName,
} from "@lexical/code";
import {
  INSERT_ORDERED_LIST_COMMAND,
  INSERT_UNORDERED_LIST_COMMAND,
  REMOVE_LIST_COMMAND,
} from "@lexical/list";
import { TOGGLE_LINK_COMMAND } from "@lexical/link";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Code,
  Link2,
  List,
  ListOrdered,
  Minus,
  Pilcrow,
  Quote,
  Undo,
  Redo,
  Strikethrough,
  Underline,
  Italic,
  ChevronDown,
  Heading1,
  Heading2,
  Heading3,
  Highlighter,
  ImagePlus,
  Columns3,
  Table2,
  Type,
  Subscript,
  Superscript,
  Eraser,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { INSERT_TABLE_COMMAND } from "@lexical/table";
import { toast } from "sonner";

export default function ToolbarPlugin() {
  const [editor] = useLexicalComposerContext();
  const [isBold, setIsBold] = useState(false);
  const [isItalic, setIsItalic] = useState(false);
  const [isUnderline, setIsUnderline] = useState(false);
  const [isStrikethrough, setIsStrikethrough] = useState(false);
  const [isCode, setIsCode] = useState(false);
  const [isLink, setIsLink] = useState(false);
  const [blockType, setBlockType] = useState("paragraph");
  const [alignment, setAlignment] = useState<"left" | "center" | "right" | "justify">(
    "left",
  );
  const [isBlockMenuOpen, setIsBlockMenuOpen] = useState(false);
  const [isInsertMenuOpen, setIsInsertMenuOpen] = useState(false);
  const [isAlignMenuOpen, setIsAlignMenuOpen] = useState(false);
  const [isTextMenuOpen, setIsTextMenuOpen] = useState(false);
  const [codeLanguage, setCodeLanguage] = useState("javascript");
  const [textColor, setTextColor] = useState("#111827");
  const [bgColor, setBgColor] = useState("#ffffff");
  const codeLanguages = getCodeLanguages();

  const updateToolbar = useCallback(() => {
    const selection = $getSelection();
    if (!$isRangeSelection(selection)) {
      return;
    }

    setIsBold(selection.hasFormat("bold"));
    setIsItalic(selection.hasFormat("italic"));
    setIsUnderline(selection.hasFormat("underline"));
    setIsStrikethrough(selection.hasFormat("strikethrough"));
    setIsCode(selection.hasFormat("code"));
    setTextColor($getSelectionStyleValueForProperty(selection, "color", "#111827"));
    setBgColor(
      $getSelectionStyleValueForProperty(selection, "background-color", "#ffffff"),
    );

    const nodes = selection.getNodes();
    const hasLink = nodes.some((node) => {
      if (node.getType() === "link") {
        return true;
      }
      const parent = node.getParent();
      return parent?.getType() === "link";
    });
    setIsLink(hasLink);

    const anchorNode = selection.anchor.getNode();
    const topLevelNode = anchorNode.getTopLevelElementOrThrow();
    const topLevelType = topLevelNode.getType();

    const currentAlignment = (
      topLevelNode as unknown as { getFormatType?: () => string }
    ).getFormatType?.();
    if (
      currentAlignment === "center" ||
      currentAlignment === "right" ||
      currentAlignment === "justify"
    ) {
      setAlignment(currentAlignment);
    } else {
      setAlignment("left");
    }

    if (topLevelType === "heading") {
      const tag = (topLevelNode as unknown as { getTag: () => string }).getTag();
      setBlockType(tag);
    } else if (topLevelType === "quote") {
      setBlockType("quote");
    } else if (topLevelType === "list") {
      const listType = (topLevelNode as unknown as { getListType: () => string }).getListType();
      setBlockType(listType === "number" ? "ol" : "ul");
    } else if (topLevelType === "code") {
      setBlockType("code");
      if ($isCodeNode(topLevelNode)) {
        setCodeLanguage(topLevelNode.getLanguage() || "javascript");
      }
    } else {
      setBlockType("paragraph");
    }
  }, []);

  useEffect(() => {
    return editor.registerUpdateListener(({ editorState }) => {
      editorState.read(() => {
        updateToolbar();
      });
    });
  }, [editor, updateToolbar]);

  const formatHeading = (headingSize: HeadingTagType) => {
    editor.update(() => {
      const selection = $getSelection();
      if ($isRangeSelection(selection)) {
        $setBlocksType(selection, () => $createHeadingNode(headingSize));
      }
    });
  };

  const formatQuote = () => {
    editor.update(() => {
      const selection = $getSelection();
      if ($isRangeSelection(selection)) {
        $setBlocksType(selection, () => $createQuoteNode());
      }
    });
  };

  const formatParagraph = () => {
    editor.update(() => {
      const selection = $getSelection();
      if ($isRangeSelection(selection)) {
        $setBlocksType(selection, () => $createParagraphNode());
      }
    });
  };

  const formatCodeBlock = () => {
    editor.update(() => {
      const selection = $getSelection();
      if ($isRangeSelection(selection)) {
        $setBlocksType(selection, () => $createCodeNode());
      }
    });
  };

  const handleBlockChange = (value: string) => {
    setBlockType(value);
    if (value === "paragraph") formatParagraph();
    else if (value === "h1") formatHeading("h1");
    else if (value === "h2") formatHeading("h2");
    else if (value === "h3") formatHeading("h3");
    else if (value === "quote") formatQuote();
    else if (value === "ul") editor.dispatchCommand(INSERT_UNORDERED_LIST_COMMAND, undefined);
    else if (value === "ol") editor.dispatchCommand(INSERT_ORDERED_LIST_COMMAND, undefined);
    else if (value === "code") formatCodeBlock();
  };

  const toggleLink = () => {
    if (isLink) {
      editor.dispatchCommand(TOGGLE_LINK_COMMAND, null);
      return;
    }
    const url = window.prompt("Enter URL");
    if (!url) {
      return;
    }
    editor.dispatchCommand(TOGGLE_LINK_COMMAND, url);
  };

  const applyTextStyle = (style: Record<string, string>) => {
    editor.update(() => {
      const selection = $getSelection();
      if ($isRangeSelection(selection)) {
        $patchStyleText(selection, style);
      }
    });
  };

  const changeCodeLanguage = (value: string) => {
    setCodeLanguage(value);
    editor.update(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) {
        return;
      }

      const topLevelNode = selection.anchor.getNode().getTopLevelElementOrThrow();
      if ($isCodeNode(topLevelNode)) {
        topLevelNode.setLanguage(value);
      }
    });
  };

  const applyAlignment = (value: "left" | "center" | "right" | "justify") => {
    setAlignment(value);
    editor.dispatchCommand(FORMAT_ELEMENT_COMMAND, value);
    setIsAlignMenuOpen(false);
  };

  const applyTextTransform = (value: "lowercase" | "uppercase" | "capitalize") => {
    applyTextStyle({ "text-transform": value });
    setIsTextMenuOpen(false);
  };

  const applyHighlight = () => {
    applyTextStyle({ "background-color": "#fef08a" });
    setIsTextMenuOpen(false);
  };

  const clearFormatting = () => {
    editor.update(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) {
        return;
      }
      if (selection.hasFormat("bold")) editor.dispatchCommand(FORMAT_TEXT_COMMAND, "bold");
      if (selection.hasFormat("italic")) editor.dispatchCommand(FORMAT_TEXT_COMMAND, "italic");
      if (selection.hasFormat("underline")) editor.dispatchCommand(FORMAT_TEXT_COMMAND, "underline");
      if (selection.hasFormat("strikethrough")) editor.dispatchCommand(FORMAT_TEXT_COMMAND, "strikethrough");
      if (selection.hasFormat("code")) editor.dispatchCommand(FORMAT_TEXT_COMMAND, "code");
      if (selection.hasFormat("subscript")) editor.dispatchCommand(FORMAT_TEXT_COMMAND, "subscript");
      if (selection.hasFormat("superscript")) editor.dispatchCommand(FORMAT_TEXT_COMMAND, "superscript");
      $patchStyleText(selection, {
        color: "",
        "background-color": "",
        "text-transform": "",
      });
    });
    setIsTextMenuOpen(false);
  };

  const blockOptions: Array<{ value: string; label: string; icon: ReactNode }> = [
    { value: "paragraph", label: "Paragraph", icon: <Pilcrow className="h-4 w-4" /> },
    { value: "h1", label: "Heading 1", icon: <Heading1 className="h-4 w-4" /> },
    { value: "h2", label: "Heading 2", icon: <Heading2 className="h-4 w-4" /> },
    { value: "h3", label: "Heading 3", icon: <Heading3 className="h-4 w-4" /> },
    { value: "quote", label: "Quote", icon: <Quote className="h-4 w-4" /> },
    { value: "ul", label: "Bullet List", icon: <List className="h-4 w-4" /> },
    { value: "ol", label: "Numbered List", icon: <ListOrdered className="h-4 w-4" /> },
    { value: "code", label: "Code Block", icon: <Code className="h-4 w-4" /> },
  ];

  const currentBlockLabel =
    blockOptions.find((option) => option.value === blockType)?.label ?? "Paragraph";

  return (
    <div className="sticky top-16 z-20 w-full max-w-full flex flex-nowrap items-center gap-1 overflow-x-auto overflow-y-hidden border-y border-gray-200 bg-gray-50 p-2 shadow-sm whitespace-nowrap dark:border-zinc-800 dark:bg-zinc-950 [&>*]:shrink-0">
      <Button
        variant="ghost"
        size="sm"
        className="h-8 w-8 p-0"
        onClick={() => editor.dispatchCommand(UNDO_COMMAND, undefined)}
        type="button"
      >
        <Undo className="h-4 w-4" />
      </Button>

      <Button
        variant="ghost"
        size="sm"
        className="h-8 w-8 p-0"
        onClick={() => editor.dispatchCommand(REDO_COMMAND, undefined)}
        type="button"
      >
        <Redo className="h-4 w-4" />
      </Button>

      <div className="w-px h-6 bg-gray-200 dark:bg-zinc-800 mx-1" />

      <Popover open={isBlockMenuOpen} onOpenChange={setIsBlockMenuOpen}>
        <PopoverTrigger asChild>
          <Button variant="outline" size="sm" className="h-8 min-w-[150px] justify-between">
            <span className="text-xs">{currentBlockLabel}</span>
            <ChevronDown className="h-4 w-4" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[260px] p-0">
          <Command>
            <CommandInput placeholder="Filter blocks..." />
            <CommandList>
              <CommandEmpty>No matching block.</CommandEmpty>
              <CommandGroup>
                {blockOptions.map((option) => (
                  <CommandItem
                    key={option.value}
                    value={`${option.label} ${option.value}`}
                    onSelect={() => {
                      handleBlockChange(option.value);
                      setIsBlockMenuOpen(false);
                    }}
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

      {blockType === "code" ? (
        <Select value={codeLanguage} onValueChange={changeCodeLanguage}>
          <SelectTrigger className="w-[160px] h-8 text-xs">
            <SelectValue placeholder="Language" />
          </SelectTrigger>
          <SelectContent>
            {codeLanguages.map((item) => (
              <SelectItem key={item} value={item}>
                {getLanguageFriendlyName(item)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}

      <div className="w-px h-6 bg-gray-200 dark:bg-zinc-800 mx-1" />

      <Button
        variant="ghost"
        size="sm"
        className={`h-8 w-8 p-0 ${isBold ? "bg-zinc-800 text-white" : ""}`}
        onClick={() => editor.dispatchCommand(FORMAT_TEXT_COMMAND, "bold")}
        type="button"
      >
        <Bold className="h-4 w-4" />
      </Button>

      <Button
        variant="ghost"
        size="sm"
        className={`h-8 w-8 p-0 ${isItalic ? "bg-zinc-800 text-white" : ""}`}
        onClick={() => editor.dispatchCommand(FORMAT_TEXT_COMMAND, "italic")}
        type="button"
      >
        <Italic className="h-4 w-4" />
      </Button>

      <Button
        variant="ghost"
        size="sm"
        className={`h-8 w-8 p-0 ${isUnderline ? "bg-zinc-800 text-white" : ""}`}
        onClick={() => editor.dispatchCommand(FORMAT_TEXT_COMMAND, "underline")}
        type="button"
      >
        <Underline className="h-4 w-4" />
      </Button>

      <Button
        variant="ghost"
        size="sm"
        className={`h-8 w-8 p-0 ${isStrikethrough ? "bg-zinc-800 text-white" : ""}`}
        onClick={() => editor.dispatchCommand(FORMAT_TEXT_COMMAND, "strikethrough")}
        type="button"
      >
        <Strikethrough className="h-4 w-4" />
      </Button>

      <Button
        variant="ghost"
        size="sm"
        className={`h-8 w-8 p-0 ${isCode ? "bg-zinc-800 text-white" : ""}`}
        onClick={() => editor.dispatchCommand(FORMAT_TEXT_COMMAND, "code")}
        type="button"
      >
        <Code className="h-4 w-4" />
      </Button>

      <Button
        variant="ghost"
        size="sm"
        className={`h-8 w-8 p-0 ${isLink ? "bg-zinc-800 text-white" : ""}`}
        onClick={toggleLink}
        type="button"
      >
        <Link2 className="h-4 w-4" />
      </Button>

      <div className="relative">
        <input
          type="color"
          value={textColor}
          onChange={(event) => {
            const value = event.target.value;
            setTextColor(value);
            applyTextStyle({ color: value });
          }}
          className="absolute inset-0 cursor-pointer opacity-0"
          aria-label="Text color"
        />
        <Button variant="ghost" size="sm" className="h-8 w-8 p-0" type="button" title="Text Color">
          <Type className="h-4 w-4" />
        </Button>
      </div>

      <div className="relative">
        <input
          type="color"
          value={bgColor}
          onChange={(event) => {
            const value = event.target.value;
            setBgColor(value);
            applyTextStyle({ "background-color": value });
          }}
          className="absolute inset-0 cursor-pointer opacity-0"
          aria-label="Background color"
        />
        <Button variant="ghost" size="sm" className="h-8 w-8 p-0" type="button" title="Background Color">
          <Highlighter className="h-4 w-4" />
        </Button>
      </div>

      <Popover open={isTextMenuOpen} onOpenChange={setIsTextMenuOpen}>
        <PopoverTrigger asChild>
          <Button variant="outline" size="sm" className="h-8 min-w-[84px] justify-between">
            <span className="text-xs">Aa</span>
            <ChevronDown className="h-4 w-4" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-[230px] p-1">
          <Command>
            <CommandList>
              <CommandGroup>
                <CommandItem onSelect={() => applyTextTransform("lowercase")}>
                  <Type className="h-4 w-4" />
                  <span>Lowercase</span>
                </CommandItem>
                <CommandItem onSelect={() => applyTextTransform("uppercase")}>
                  <Type className="h-4 w-4" />
                  <span>Uppercase</span>
                </CommandItem>
                <CommandItem onSelect={() => applyTextTransform("capitalize")}>
                  <Type className="h-4 w-4" />
                  <span>Capitalize</span>
                </CommandItem>
                <CommandItem onSelect={() => editor.dispatchCommand(FORMAT_TEXT_COMMAND, "subscript")}>
                  <Subscript className="h-4 w-4" />
                  <span>Subscript</span>
                </CommandItem>
                <CommandItem onSelect={() => editor.dispatchCommand(FORMAT_TEXT_COMMAND, "superscript")}>
                  <Superscript className="h-4 w-4" />
                  <span>Superscript</span>
                </CommandItem>
                <CommandItem onSelect={applyHighlight}>
                  <Highlighter className="h-4 w-4" />
                  <span>Highlight</span>
                </CommandItem>
                <CommandItem onSelect={clearFormatting}>
                  <Eraser className="h-4 w-4" />
                  <span>Clear Formatting</span>
                </CommandItem>
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>

      <div className="w-px h-6 bg-gray-200 dark:bg-zinc-800 mx-1" />

      <Popover open={isInsertMenuOpen} onOpenChange={setIsInsertMenuOpen}>
        <PopoverTrigger asChild>
          <Button variant="outline" size="sm" className="h-8 min-w-[92px] justify-between">
            <span className="text-xs">Insert</span>
            <ChevronDown className="h-4 w-4" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-[220px] p-1">
          <Command>
            <CommandList>
              <CommandGroup>
                <CommandItem
                  onSelect={() => {
                    editor.dispatchCommand(INSERT_UNORDERED_LIST_COMMAND, undefined);
                    setIsInsertMenuOpen(false);
                  }}
                >
                  <List className="h-4 w-4" />
                  <span>Bullet List</span>
                </CommandItem>
                <CommandItem
                  onSelect={() => {
                    editor.dispatchCommand(INSERT_ORDERED_LIST_COMMAND, undefined);
                    setIsInsertMenuOpen(false);
                  }}
                >
                  <ListOrdered className="h-4 w-4" />
                  <span>Numbered List</span>
                </CommandItem>
                <CommandItem
                  onSelect={() => {
                    editor.dispatchCommand(INSERT_TABLE_COMMAND, {
                      rows: "3",
                      columns: "3",
                      includeHeaders: true,
                    });
                    setIsInsertMenuOpen(false);
                  }}
                >
                  <Table2 className="h-4 w-4" />
                  <span>Table</span>
                </CommandItem>
                <CommandItem
                  onSelect={() => {
                    editor.dispatchCommand(REMOVE_LIST_COMMAND, undefined);
                    setIsInsertMenuOpen(false);
                  }}
                >
                  <Minus className="h-4 w-4" />
                  <span>Remove List</span>
                </CommandItem>
                <CommandItem
                  onSelect={() => {
                    formatQuote();
                    setIsInsertMenuOpen(false);
                  }}
                >
                  <Quote className="h-4 w-4" />
                  <span>Quote</span>
                </CommandItem>
                <CommandItem
                  onSelect={() => {
                    formatParagraph();
                    setIsInsertMenuOpen(false);
                  }}
                >
                  <Pilcrow className="h-4 w-4" />
                  <span>Paragraph</span>
                </CommandItem>
                <CommandItem
                  onSelect={() => {
                    toast.info("Image block is not enabled in this build yet.");
                    setIsInsertMenuOpen(false);
                  }}
                >
                  <ImagePlus className="h-4 w-4" />
                  <span>Image</span>
                </CommandItem>
                <CommandItem
                  onSelect={() => {
                    toast.info("Columns layout is not enabled in this build yet.");
                    setIsInsertMenuOpen(false);
                  }}
                >
                  <Columns3 className="h-4 w-4" />
                  <span>Columns Layout</span>
                </CommandItem>
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>

      <Popover open={isAlignMenuOpen} onOpenChange={setIsAlignMenuOpen}>
        <PopoverTrigger asChild>
          <Button variant="outline" size="sm" className="h-8 min-w-[120px] justify-between">
            <span className="text-xs capitalize">{alignment} Align</span>
            <ChevronDown className="h-4 w-4" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-[180px] p-1">
          <Command>
            <CommandList>
              <CommandGroup>
                <CommandItem onSelect={() => applyAlignment("left")}>
                  <AlignLeft className="h-4 w-4" />
                  <span>Left Align</span>
                </CommandItem>
                <CommandItem onSelect={() => applyAlignment("center")}>
                  <AlignCenter className="h-4 w-4" />
                  <span>Center Align</span>
                </CommandItem>
                <CommandItem onSelect={() => applyAlignment("right")}>
                  <AlignRight className="h-4 w-4" />
                  <span>Right Align</span>
                </CommandItem>
                <CommandItem onSelect={() => applyAlignment("justify")}>
                  <AlignJustify className="h-4 w-4" />
                  <span>Justify</span>
                </CommandItem>
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
}
