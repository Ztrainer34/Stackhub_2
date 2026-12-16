import { describe, expect, it, vi } from "vitest";
import { isOtherPage, onPageNavigationStart, startNavigation } from "@/lib/navigation-loading";

const here = "https://stackhub.me/tools?page=2";

describe("isOtherPage", () => {
  it("is true for another pathname", () => {
    expect(isOtherPage("/playbooks", here)).toBe(true);
    expect(isOtherPage("https://stackhub.me/tool/abc", here)).toBe(true);
  });

  it("is false when only the query or hash changes", () => {
    expect(isOtherPage("?page=3", here)).toBe(false);
    expect(isOtherPage("/tools", here)).toBe(false);
    expect(isOtherPage("#top", here)).toBe(false);
  });
});

describe("startNavigation", () => {
  it("notifies listeners only for another page, until they unsubscribe", async () => {
    const listener = vi.fn();
    const unsubscribe = onPageNavigationStart(listener);

    startNavigation("?page=3", here);
    startNavigation("/playbooks", here);
    // Not synchronously: the caller is inside a React transition.
    expect(listener).not.toHaveBeenCalled();
    await Promise.resolve();
    unsubscribe();
    startNavigation("/community", here);
    await Promise.resolve();

    expect(listener).toHaveBeenCalledTimes(1);
  });
});
