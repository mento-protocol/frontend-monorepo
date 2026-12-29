import { describe, expect, it } from "vitest";
import { htmlToMarkdown, markdownToHtml } from "./proposal-markdown";

/** Drops what the editor ignores: line breaks next to tags, and `<br />`. */
const asEditorReads = (html: string) =>
  html
    .replace(/>\n+|\n+<(?!\/code)/g, (match) => match.trim())
    .replace(/\/>/g, ">");

describe("proposal markdown", () => {
  it.each([
    ["a bullet list", "<ul><li>one</li><li>two</li></ul>"],
    ["a numbered list", "<ol><li>one</li><li>two</li></ol>"],
    ["a nested list", "<ul><li>one<ul><li>inner</li></ul></li></ul>"],
    ["a quote", "<blockquote><p>quoted</p></blockquote>"],
    ["a code block", "<pre><code>a *b*\n  &lt;c&gt;</code></pre>"],
    ["a code block's blank last line", "<pre><code>a\n</code></pre>"],
    ["inline code", "<p>call <code>a_b()</code></p>"],
    ["a fourth-level heading", "<h4>Heading</h4>"],
    ["a line break", "<p>one<br>two</p>"],
    ["a divider", "<p>one</p><hr><p>two</p>"],
    [
      "bold, italic and links",
      '<p><strong>b</strong> <em>i</em> <a href="https://a.example">l</a></p>',
    ],
    [
      "bold text after a typed tag",
      "<p>&lt;address&gt; <strong>b</strong> o_r</p>",
    ],
    ["a typed entity", "<p>&amp;copy; AT&amp;T</p>"],
    ["typed tildes", "<p>~~~ a ~b~</p>"],
    ["a typed 1)", "<p>1) one ~5~</p>"],
    ["a phone link", '<p><a href="tel:+49301234">call</a></p>'],
    ["a text message link", '<p><a href="sms:+49301234">text</a></p>'],
    ["a list that starts at 3", '<ol start="3"><li>three</li></ol>'],
    [
      "characters that mean something in Markdown",
      "<p>1. * _ # [x] 2 &gt; 1</p>",
    ],
  ])("keeps %s when the author comes back to edit", (_name, html) => {
    const stored = htmlToMarkdown(html);
    const reopened = markdownToHtml(stored);

    expect(asEditorReads(reopened)).toBe(html);
    expect(htmlToMarkdown(reopened)).toBe(stored);
  });

  it("drops a link that would run a script", () => {
    expect(markdownToHtml("[x](javascript:alert(1))")).not.toContain(
      "javascript",
    );
  });

  it("does not turn typed tags into markup", () => {
    const stored = htmlToMarkdown("<p>&lt;img src=x onerror=alert(1)&gt;</p>");
    expect(markdownToHtml(stored)).not.toContain("<img");
  });
});
