"use client";
import { Card, CardContent, CardHeader, CardTitle } from "@mento-protocol/ui";
import { useMemo } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import DOMPurify from "dompurify";
import { urlTransform } from "@/lib/proposal-markdown";
import { BASE_ALLOWED_TAGS, ALLOWED_ATTR } from "@/lib/sanitization";

function decodeHtmlEntities(text: string): string {
  const textArea = document.createElement("textarea");
  textArea.innerHTML = text;
  return textArea.value;
}

function sanitizeHtml(html: string): string {
  // Decode HTML entities first
  const decoded = decodeHtmlEntities(html);
  // Then sanitize to remove any dangerous content like <script> tags
  return DOMPurify.sanitize(decoded, {
    ALLOWED_TAGS: BASE_ALLOWED_TAGS,
    ALLOWED_ATTR,
  });
}

/** Completes addresses such as `mento.org`; leaves `mailto:` and others alone. */
function toPublicHref(href: string | undefined): string | undefined {
  if (!href) return undefined;
  if (/^http:\/\//i.test(href)) return href.replace(/^http:/i, "https:");
  return /^[a-z][a-z\d+.-]*:/i.test(href) ? href : `https://${href}`;
}

interface ProposalDescriptionProps {
  description?: string;
}

export const ProposalDescription = ({
  description,
}: ProposalDescriptionProps) => {
  const descriptionType = useMemo(() => {
    return description?.match(/^<\w+>|<\/\w+>$/) ? "html" : "text";
  }, [description]);

  return (
    <Card className="mt-4 border-border">
      <CardHeader>
        <CardTitle className="text-2xl">Proposal Description</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="prose prose-invert">
          {description ? (
            descriptionType === "html" ? (
              <div
                dangerouslySetInnerHTML={{
                  __html: sanitizeHtml(description),
                }}
                data-testid="proposalDescriptionLabel"
              />
            ) : (
              <div data-testid="proposalDescriptionLabel">
                <Markdown
                  remarkPlugins={[remarkGfm]}
                  urlTransform={urlTransform}
                  components={{
                    a: (props) => (
                      <a
                        {...props}
                        href={toPublicHref(props.href)}
                        target="_blank"
                        rel="noopener noreferrer"
                      />
                    ),
                  }}
                >
                  {description}
                </Markdown>
              </div>
            )
          ) : (
            <p>No description available</p>
          )}
        </div>
      </CardContent>
    </Card>
  );
};
