// Civitai の説明文 HTML の表示（CWF-DD-001 F-W05、CWF-BD-001 §1.2 #7）。
// DOMPurify で無害化した DOM を差し込む。HTML の文字列を innerHTML に入れない。
import DOMPurify from "dompurify";
import { useEffect, useRef } from "react";

const FORBID_TAGS = ["script", "style", "iframe", "object", "embed", "form", "img"];

DOMPurify.addHook("afterSanitizeAttributes", (node) => {
  if (node instanceof HTMLAnchorElement) {
    node.setAttribute("target", "_blank");
    node.setAttribute("rel", "noopener noreferrer");
  }
});

/** 無害化した DOM を返す。on で始まる属性、javascript: などの URL、FORBID_TAGS の要素を除く。 */
export function sanitizeDescription(html: string): DocumentFragment {
  return DOMPurify.sanitize(html, {
    RETURN_DOM_FRAGMENT: true,
    FORBID_TAGS,
    FORBID_ATTR: ["style"],
  });
}

export function SafeHtml({ html }: { readonly html: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.replaceChildren(sanitizeDescription(html));
  }, [html]);
  return <div className="description" ref={ref} />;
}
