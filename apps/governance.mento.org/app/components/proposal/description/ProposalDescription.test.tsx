// @vitest-environment jsdom
import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@mento-protocol/ui", () => {
  const Box = ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  );
  return { Card: Box, CardContent: Box, CardHeader: Box, CardTitle: Box };
});

import { ProposalDescription } from "./ProposalDescription";

afterEach(cleanup);

describe("ProposalDescription links", () => {
  it.each([
    ["https://mento.org/a", "https://mento.org/a"],
    ["http://mento.org", "https://mento.org"],
    ["mento.org", "https://mento.org"],
    ["mailto:gov@mento.org", "mailto:gov@mento.org"],
    ["tel:+4930123", "tel:+4930123"],
    ["javascript:alert(1)", null],
  ])("publishes %s as %s", (address, href) => {
    render(<ProposalDescription description={`[link](${address})`} />);
    expect(screen.getByText("link").getAttribute("href")).toBe(href);
  });
});
