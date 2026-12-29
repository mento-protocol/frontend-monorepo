import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/utils/logger", () => ({ logger: { error: vi.fn() } }));

import { tryClipboardSet } from "./clipboard";

afterEach(() => vi.unstubAllGlobals());

describe("tryClipboardSet", () => {
  it.each([
    [true, () => Promise.resolve()],
    [false, () => Promise.reject(new Error("denied"))],
  ])("returns %s when that is what happened", async (copied, writeText) => {
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    await expect(tryClipboardSet("0xabc")).resolves.toBe(copied);
  });
});
