import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown, { defaultUrlTransform } from "react-markdown";
import TurndownService from "turndown";

/** Turns the editor's HTML into the Markdown that is published on-chain. */
export function htmlToMarkdown(html: string): string {
  const turndownService = new TurndownService({
    headingStyle: "atx", // Use # style headings instead of underline style
    codeBlockStyle: "fenced",
    emDelimiter: "*",
    hr: "---", // Use --- for horizontal rules instead of *
  });

  // Add custom rule for HR elements
  turndownService.addRule("horizontalRule", {
    filter: "hr",
    replacement: function () {
      return "\n\n---\n\n";
    },
  });

  // Text that Markdown would read as a tag, an entity, a numbered list or (on
  // the published page) as struck through. Turndown leaves these alone.
  const escape = turndownService.escape.bind(turndownService);
  turndownService.escape = (text) =>
    escape(text)
      .replace(/<(?=[a-z/!?])/gi, "\\<")
      .replace(/&(?=#?\w+;)/g, "\\&")
      .replace(/\\?~/g, "\\~")
      .replace(/^(\d+)\)(?=\s|$)/, "$1\\)");

  // Turndown drops the last line break of a code block. Add one to be dropped,
  // so that a blank last line survives.
  return turndownService.turndown(
    html.replace(/<\/code><\/pre>/g, "\n</code></pre>"),
  );
}

/** Link types the editor accepts but react-markdown drops by default. */
export function urlTransform(url: string): string {
  return /^(?:tel|sms|callto|cid|ftps?):/i.test(url)
    ? url
    : defaultUrlTransform(url);
}

/**
 * Turns stored Markdown back into HTML for the editor and the review step.
 *
 * It has to understand everything `htmlToMarkdown` writes. Anything it leaves
 * as plain text is escaped by the next edit and published that way.
 * react-markdown also renders the published proposal.
 */
export function markdownToHtml(markdown: string): string {
  // Markdown ends a code block with a line break that is not part of the code.
  // The editor would show it as an empty last line.
  return renderToStaticMarkup(
    createElement(ReactMarkdown, { urlTransform }, markdown),
  ).replace(/\n<\/code><\/pre>/g, "</code></pre>");
}
