import { describe, expect, it } from "vitest";
import { normalizeWebsite } from "@/lib/website";

describe("normalizeWebsite", () => {
  it.each([
    ["stackhub.me", "https://stackhub.me"],
    ["www.stackhub.me", "https://www.stackhub.me"],
    ["  stackhub.me/pricing  ", "https://stackhub.me/pricing"],
    ["https://www.stackhub.me", "https://www.stackhub.me"],
    ["http://stackhub.me", "http://stackhub.me"],
  ])("reads %j as %j", (typed, saved) => {
    expect(normalizeWebsite(typed)).toBe(saved);
  });

  it.each([
    "",
    "hello",
    "hello.",
    "stack hub.me",
    "javascript:alert(1)",
    "data:text/html,hi",
    "ftp://stackhub.me",
    "name@stackhub.me",
    "https://",
  ])("rejects %j", (typed) => {
    expect(normalizeWebsite(typed)).toBeNull();
  });
});
