import { logger } from "@/utils/logger";

export function isClipboardReadSupported() {
  return !!navigator?.clipboard?.readText;
}

/** Returns whether the browser really copied the value. */
export async function tryClipboardSet(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch (error) {
    logger.error("Failed to set clipboard", error);
    return false;
  }
}

export async function tryClipboardGet() {
  try {
    // Note: doesn't work in firefox, which only allows extensions to read clipboard
    const value = await navigator.clipboard.readText();
    return value;
  } catch (error) {
    logger.error("Failed to read from clipboard", error);
    return null;
  }
}
