// @vitest-environment jsdom
import React from "react";
import { describe, expect, it, vi } from "vitest";

const request = vi.hoisted(() => ({ cookie: "" }));
const font = vi.hoisted(() => () => ({ variable: "", className: "" }));

vi.mock("@rainbow-me/rainbowkit/styles.css", () => ({}));
vi.mock("@mento-protocol/ui/globals.css", () => ({}));
vi.mock("./globals.css", () => ({}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ cookie: request.cookie }),
}));
vi.mock("next/font/google", () => ({ Geist: font, Geist_Mono: font }));
vi.mock("next/font/local", () => ({ default: font }));
vi.mock("@mento-protocol/ui", () => ({
  CommunityCard: () => null,
  Footer: () => null,
  IconCheck: () => null,
  Toaster: () => null,
}));
vi.mock("@vercel/analytics/react", () => ({ Analytics: () => null }));
vi.mock("./apollo-provider", () => ({ ApolloProvider: () => null }));
vi.mock("./components/nav/header", () => ({ Header: () => null }));
vi.mock("./components/providers", () => ({ ClientProviders: () => null }));
vi.mock("@/env.mjs", () => ({ env: { NEXT_PUBLIC_STORAGE_URL: "" } }));

import RootLayout from "./layout";

describe("RootLayout", () => {
  it.each(['wagmi.store={"state":{"conn', "wagmi.store=null"])(
    "renders for a visitor whose wallet cookie is damaged: %s",
    async (cookie) => {
      request.cookie = cookie;
      await expect(RootLayout({ children: <main /> })).resolves.toBeTruthy();
    },
  );
});
