import { $isCodeNode, CodeHighlightNode, registerCodeHighlighting } from "@lexical/code";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { $isTextNode, TextNode } from "lexical";
import { useEffect } from "react";

export function CodeHighlightingPlugin() {
  const [editor] = useLexicalComposerContext();

  useEffect(() => {
    return registerCodeHighlighting(editor);
  }, [editor]);

  return null;
}

export function NormalizeCodeStylesPlugin() {
  const [editor] = useLexicalComposerContext();

  useEffect(() => {
    const unregisterText = editor.registerNodeTransform(TextNode, (node) => {
      if (!$isTextNode(node)) {
        return;
      }

      const topLevel = node.getTopLevelElement();
      if (!$isCodeNode(topLevel)) {
        return;
      }

      if (node.getStyle()) {
        node.setStyle("");
      }
    });

    const unregisterCodeHighlight = editor.registerNodeTransform(CodeHighlightNode, (node) => {
      const topLevel = node.getTopLevelElement();
      if (!$isCodeNode(topLevel)) {
        return;
      }

      if (node.getStyle()) {
        node.setStyle("");
      }
    });

    return () => {
      unregisterText();
      unregisterCodeHighlight();
    };
  }, [editor]);

  return null;
}

