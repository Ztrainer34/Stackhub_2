"use client";

import * as React from "react";
import { X } from "lucide-react";

import { GoalCounter } from "@/components/goal-counter";
import { ToolLogo } from "@/components/tool-logo";
import { ToolSearch, type AutocompletedTool, type SuggestedTool } from "@/app/new/tool-search";
import { goalLabel, goalPlaceholders, type PostTool, type PostType } from "@/lib/post";
import { MAX_POST_TOOLS, minToolsFor, toolCountHint } from "@/lib/post-details";

/** The italic caption above each field, which sets them apart from the post. */
export function DetailLabel({
  htmlFor,
  children,
}: {
  htmlFor?: string;
  children: React.ReactNode;
}) {
  const className = "block font-serif italic text-sm text-muted-foreground mb-1";
  return htmlFor ? (
    <label htmlFor={htmlFor} className={className}>
      {children}
    </label>
  ) : (
    <span className={className}>{children}</span>
  );
}

function ToolChip({
  name,
  logoUrl,
  pending,
  canRemove,
  onRemove,
  isSubject = false,
}: {
  name: string;
  logoUrl: string;
  pending: boolean;
  canRemove: boolean;
  onRemove: () => void;
  /** The tool an alternatives post is about: never removable here. */
  isSubject?: boolean;
}) {
  const removable = canRemove && !isSubject;
  return (
    <span
      className={`inline-flex max-w-full items-center gap-2 rounded-md border py-1 pl-1.5 pr-1 text-sm ${
        pending ? "border-orange-200 bg-orange-50 dark:border-orange-900 dark:bg-orange-950" : "bg-muted/40"
      }`}
    >
      <ToolLogo name={name} logoUrl={logoUrl} size="sm" className="shrink-0" />
      <span className="truncate">{name}</span>
      {pending && <span className="shrink-0 text-xs italic text-muted-foreground">pending review</span>}
      {isSubject && <span className="shrink-0 text-xs italic text-muted-foreground">alternatives to</span>}
      <button
        type="button"
        onClick={onRemove}
        disabled={!removable}
        aria-label={`Remove ${name}`}
        title={
          isSubject
            ? `This post is about ${name}, so it stays.`
            : canRemove
              ? `Remove ${name}`
              : "A post needs at least this many tools. Add another one first."
        }
        className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </span>
  );
}

/**
 * The goal and tools on the edit screen. Unlike the post below them these are
 * not part of the draft, so they read as form fields: an italic caption, and
 * the goal in the same serif italic.
 */
export function PostDetails({
  type,
  goal,
  onGoalChange,
  onGoalDone,
  tools,
  suggested,
  onAddTool,
  onRemoveTool,
  onSuggestTool,
  onRemoveSuggested,
  subjectToolId,
}: {
  type: PostType;
  goal: string;
  onGoalChange: (goal: string) => void;
  onGoalDone: () => void;
  tools: PostTool[];
  suggested: SuggestedTool[];
  onAddTool: (tool: AutocompletedTool) => void;
  onRemoveTool: (id: string) => void;
  onSuggestTool: (tool: SuggestedTool) => void;
  onRemoveSuggested: (id: string) => void;
  /** Alternatives posts: the tool they are alternatives to. */
  subjectToolId?: string | null;
}) {
  const goalRef = React.useRef<HTMLTextAreaElement>(null);

  // The goal is a sentence or two; grow to fit rather than scroll in a box.
  React.useLayoutEffect(() => {
    const el = goalRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [goal]);

  const total = tools.length + suggested.length;
  const canRemove = total > minToolsFor(type);

  return (
    <div className="mx-auto w-full max-w-[648px] space-y-6 px-12 pt-6 max-[480px]:px-6">
      <div>
        <DetailLabel htmlFor="post-goal">{goalLabel(type)}</DetailLabel>
        <textarea
          id="post-goal"
          ref={goalRef}
          value={goal}
          onChange={(e) => onGoalChange(e.target.value)}
          onKeyDown={(e) => {
            // One line of intent, like the title: Enter moves on.
            if (e.key === "Enter") {
              e.preventDefault();
              onGoalDone();
            }
          }}
          rows={1}
          placeholder={goalPlaceholders[type]}
          className="block w-full resize-none overflow-hidden border-none bg-transparent p-0 font-serif text-lg italic outline-none placeholder:text-muted-foreground/60"
        />
        <GoalCounter length={goal.length} />
      </div>

      <div>
        <DetailLabel>
          Featured tools <span className="not-italic">· {toolCountHint(type)}</span>
        </DetailLabel>
        <div className="flex flex-wrap items-center gap-2">
          {tools.map((tool) => (
            <ToolChip
              key={tool.id}
              name={tool.name}
              logoUrl={tool.logo_url}
              pending={tool.is_ticket}
              canRemove={canRemove}
              onRemove={() => onRemoveTool(tool.id)}
              isSubject={!!subjectToolId && tool.id === subjectToolId}
            />
          ))}
          {suggested.map((tool) => (
            <ToolChip
              key={tool.id}
              name={tool.name}
              logoUrl=""
              pending
              canRemove={canRemove}
              onRemove={() => onRemoveSuggested(tool.id)}
            />
          ))}
          <ToolSearch
            disabled={total >= MAX_POST_TOOLS}
            onSelect={onAddTool}
            onSuggestTool={onSuggestTool}
          />
        </div>
      </div>
    </div>
  );
}
