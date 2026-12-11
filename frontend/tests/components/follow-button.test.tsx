import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const mutations = vi.hoisted(() => ({
  follow: vi.fn(),
  unfollow: vi.fn(),
}));

vi.mock("@/lib/queries/use-user-actions", () => ({
  useFollowUser: () => ({ mutate: mutations.follow }),
  useUnfollowUser: () => ({ mutate: mutations.unfollow }),
}));

import { FollowButton } from "@/components/follow-button";

beforeEach(() => {
  mutations.follow.mockReset();
  mutations.unfollow.mockReset();
});

describe("FollowButton", () => {
  it("shows the icon, and the secondary variant once followed, by default", () => {
    const { container } = render(<FollowButton userId="u1" initialFollowing />);
    const button = screen.getByRole("button", { name: "Following" });
    expect(container.querySelector("svg")).not.toBeNull();
    expect(button.className).toContain("bg-secondary");
  });

  it("hides the icon with showIcon={false}", () => {
    const { container } = render(<FollowButton userId="u1" showIcon={false} />);
    expect(screen.getByRole("button", { name: "Follow" })).toBeInTheDocument();
    expect(container.querySelector("svg")).toBeNull();
  });

  it("uses followingVariant once followed", () => {
    render(<FollowButton userId="u1" initialFollowing followingVariant="default" />);
    const button = screen.getByRole("button", { name: "Following" });
    expect(button.className).toContain("bg-primary");
    expect(button.className).not.toContain("bg-secondary");
  });

  it("reflects the follow state in aria-pressed", () => {
    render(<FollowButton userId="u1" />);
    const button = screen.getByRole("button", { name: "Follow" });
    expect(button).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(button);
    expect(screen.getByRole("button", { name: "Following" })).toHaveAttribute("aria-pressed", "true");
  });

  it("calls onFollowChange with the new state", () => {
    const onFollowChange = vi.fn();
    render(<FollowButton userId="u1" onFollowChange={onFollowChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Follow" }));
    expect(onFollowChange).toHaveBeenCalledWith(true);
    expect(mutations.follow).toHaveBeenCalledWith("u1", expect.anything());
  });

  // "border-input" is only in the outline variant; bg-primary / bg-secondary are
  // the followed looks, so this fails if the unfollowed button used the wrong one.
  it("uses variant while unfollowed", () => {
    render(<FollowButton userId="u1" variant="outline" followingVariant="default" />);
    const button = screen.getByRole("button", { name: "Follow" });
    expect(button.className).toContain("border-input");
    expect(button.className).not.toContain("bg-primary");
  });

  it("switches from variant to followingVariant when followed", () => {
    render(<FollowButton userId="u1" variant="outline" followingVariant="default" />);
    fireEvent.click(screen.getByRole("button", { name: "Follow" }));
    const button = screen.getByRole("button", { name: "Following" });
    expect(button.className).toContain("bg-primary");
    expect(button.className).not.toContain("border-input");
  });

  it("unfollows (and does not follow) when a followed button is clicked", () => {
    render(<FollowButton userId="u1" initialFollowing />);
    fireEvent.click(screen.getByRole("button", { name: "Following" }));
    expect(mutations.unfollow).toHaveBeenCalledWith("u1", expect.anything());
    expect(mutations.follow).not.toHaveBeenCalled();
  });

  it("flips aria-pressed to false when a followed button is clicked", () => {
    render(<FollowButton userId="u1" initialFollowing />);
    fireEvent.click(screen.getByRole("button", { name: "Following" }));
    expect(screen.getByRole("button", { name: "Follow" })).toHaveAttribute("aria-pressed", "false");
  });

  it("calls onFollowChange(false) when a followed button is clicked", () => {
    const onFollowChange = vi.fn();
    render(<FollowButton userId="u1" initialFollowing onFollowChange={onFollowChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Following" }));
    expect(onFollowChange).toHaveBeenCalledTimes(1);
    expect(onFollowChange).toHaveBeenCalledWith(false);
  });

  // The update is optimistic; if the request fails the button must not keep
  // claiming a follow that never happened.
  it("reverts to unfollowed when the follow request fails", () => {
    mutations.follow.mockImplementation((_id: string, opts: { onError?: (e: Error) => void }) =>
      opts.onError?.(new Error("network")),
    );
    render(<FollowButton userId="u1" />);
    fireEvent.click(screen.getByRole("button", { name: "Follow" }));
    expect(screen.getByRole("button", { name: "Follow" })).toHaveAttribute("aria-pressed", "false");
  });

  it("tells the parent about the optimistic follow and then the revert", () => {
    mutations.follow.mockImplementation((_id: string, opts: { onError?: (e: Error) => void }) =>
      opts.onError?.(new Error("network")),
    );
    const onFollowChange = vi.fn();
    render(<FollowButton userId="u1" onFollowChange={onFollowChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Follow" }));
    expect(onFollowChange).toHaveBeenCalledTimes(2);
    expect(onFollowChange).toHaveBeenNthCalledWith(1, true);
    expect(onFollowChange).toHaveBeenNthCalledWith(2, false);
  });

  it("reverts to followed when the unfollow request fails", () => {
    mutations.unfollow.mockImplementation((_id: string, opts: { onError?: (e: Error) => void }) =>
      opts.onError?.(new Error("network")),
    );
    render(<FollowButton userId="u1" initialFollowing />);
    fireEvent.click(screen.getByRole("button", { name: "Following" }));
    expect(screen.getByRole("button", { name: "Following" })).toHaveAttribute("aria-pressed", "true");
  });

  it("tells the parent about the optimistic unfollow and then the revert", () => {
    mutations.unfollow.mockImplementation((_id: string, opts: { onError?: (e: Error) => void }) =>
      opts.onError?.(new Error("network")),
    );
    const onFollowChange = vi.fn();
    render(<FollowButton userId="u1" initialFollowing onFollowChange={onFollowChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Following" }));
    expect(onFollowChange).toHaveBeenCalledTimes(2);
    expect(onFollowChange).toHaveBeenNthCalledWith(1, false);
    expect(onFollowChange).toHaveBeenNthCalledWith(2, true);
  });

  // Cards are reused as lists re-sort or page: the button for user A must not
  // carry A's state over to user B.
  it("resets to the new user's initialFollowing when userId changes", () => {
    const { rerender } = render(<FollowButton userId="a" initialFollowing />);
    expect(screen.getByRole("button", { name: "Following" })).toHaveAttribute("aria-pressed", "true");
    rerender(<FollowButton userId="b" initialFollowing={false} />);
    expect(screen.getByRole("button", { name: "Follow" })).toHaveAttribute("aria-pressed", "false");
  });

  it("resets to followed when userId changes to a followed user", () => {
    const { rerender } = render(<FollowButton userId="a" />);
    rerender(<FollowButton userId="b" initialFollowing />);
    expect(screen.getByRole("button", { name: "Following" })).toHaveAttribute("aria-pressed", "true");
  });

  // The button sits inside clickable cards: following someone must not also
  // open their profile.
  it("does not bubble the click to a clickable parent", () => {
    const onParentClick = vi.fn();
    render(
      <div onClick={onParentClick}>
        <FollowButton userId="u1" />
      </div>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Follow" }));
    expect(onParentClick).not.toHaveBeenCalled();
  });

  it("does not trigger the default navigation of a parent link", () => {
    render(
      <a href="#profile">
        <FollowButton userId="u1" />
      </a>,
    );
    // fireEvent returns false when the event's default was prevented.
    const notPrevented = fireEvent.click(screen.getByRole("button", { name: "Follow" }));
    expect(notPrevented).toBe(false);
  });
});
