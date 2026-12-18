import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  addToStack,
  removeFromStack,
  addToWatchlist,
  removeFromWatchlist,
  addToOldStack,
  removeFromOldStack,
  followTool,
  unfollowTool,
  getTool,
} from "../tool";
import { toast } from "sonner";
import { createClient } from "@/utils/supabase/client";
import {
  applyAddToStack,
  applyAddToWatchlist,
  applyAddToOldStack,
  applyRemoveFromStack,
  applyRemoveFromWatchlist,
  applyRemoveFromOldStack,
} from "@/lib/tool-list-state";
import { toolActionMessage, ToolAction, ToolBefore } from "@/lib/tool-action-toasts";

/**
 * Success toast after a tool icon is tapped: on touch screens the icons'
 * tooltips never show, so this says what just happened. One toast per tool,
 * so quick repeated taps replace it instead of stacking. Removals get an Undo.
 * Errors are still reported by the components that call these hooks.
 */
function showToolToast(
  toolId: string,
  action: ToolAction,
  before: unknown,
  undo?: () => Promise<unknown>
) {
  const { title, description } = toolActionMessage(action, before as ToolBefore | undefined);
  toast.success(title, {
    id: `tool-action-${toolId}`,
    description,
    duration: undo ? 4000 : 2000,
    // Set explicitly (even to undefined) so a replaced toast drops an old Undo.
    action: undo
      ? {
          label: "Undo",
          onClick: () => {
            undo().catch(() =>
              toast.error("Something went wrong", {
                description: "Could not undo. Please try again.",
              })
            );
          },
        }
      : undefined,
  });
}

/** After an undo, refresh the profile lists too (the row may have left the page). */
function refreshProfileLists(queryClient: ReturnType<typeof useQueryClient>) {
  for (const key of ["user-stack", "user-watchlist", "user-old-stack", "followed-tools"]) {
    queryClient.invalidateQueries({ queryKey: [key] });
  }
}

export function useTool(toolId: string) {
  return useQuery({
    queryKey: ["tool", toolId],
    queryFn: async () => {
      const supabase = createClient();
      return getTool(supabase, toolId);
    },
    enabled: !!toolId,
  });
}

export function useAddToStack() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (toolId: string) => {
      const supabase = createClient();
      return addToStack(supabase, toolId);
    },
    onMutate: async (toolId) => {
      // Cancel any outgoing refetches
      await queryClient.cancelQueries({ queryKey: ["tool", toolId] });
      
      // Snapshot the previous value
      const previousTool = queryClient.getQueryData(["tool", toolId]);
      
      // Optimistically apply the same rule the Go handler applies.
      queryClient.setQueryData(["tool", toolId], (old: unknown) =>
        old && typeof old === "object" ? applyAddToStack(old) : old
      );

      // Return context with the snapshotted value
      return { previousTool };
    },
    onError: (_err, toolId, context) => {
      // If the mutation fails, roll back
      queryClient.setQueryData(["tool", toolId], context?.previousTool);
    },
    onSuccess: (_data, toolId, context) =>
      showToolToast(toolId, "add-stack", context?.previousTool),
    onSettled: () => {
      // Don't refetch the tool, just the lists it moved between.
      queryClient.invalidateQueries({ queryKey: ["stack"] });
      queryClient.invalidateQueries({ queryKey: ["followed-tools"] });
    },
  });
}

export function useRemoveFromStack() {
  const queryClient = useQueryClient();
  const undoMutation = useAddToStack();

  return useMutation({
    mutationFn: (toolId: string) => {
      const supabase = createClient();
      return removeFromStack(supabase, toolId);
    },
    onMutate: async (toolId) => {
      await queryClient.cancelQueries({ queryKey: ["tool", toolId] });
      const previousTool = queryClient.getQueryData(["tool", toolId]);
      
      queryClient.setQueryData(["tool", toolId], (old: unknown) =>
        old && typeof old === "object" ? applyRemoveFromStack(old) : old
      );
      
      return { previousTool };
    },
    onError: (_err, toolId, context) => {
      queryClient.setQueryData(["tool", toolId], context?.previousTool);
    },
    onSuccess: (_data, toolId, context) =>
      showToolToast(toolId, "remove-stack", context?.previousTool, async () => {
        await undoMutation.mutateAsync(toolId);
        refreshProfileLists(queryClient);
      }),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["stack"] });
    },
  });
}

export function useAddToWatchlist() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (toolId: string) => {
      const supabase = createClient();
      return addToWatchlist(supabase, toolId);
    },
    onMutate: async (toolId) => {
      await queryClient.cancelQueries({ queryKey: ["tool", toolId] });
      const previousTool = queryClient.getQueryData(["tool", toolId]);
      
      queryClient.setQueryData(["tool", toolId], (old: unknown) =>
        old && typeof old === "object" ? applyAddToWatchlist(old) : old
      );

      return { previousTool };
    },
    onError: (_err, toolId, context) => {
      queryClient.setQueryData(["tool", toolId], context?.previousTool);
    },
    onSuccess: (_data, toolId, context) =>
      showToolToast(toolId, "add-watchlist", context?.previousTool),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["watchlist"] });
      // Auto-follow means the followed-tools list changed too.
      queryClient.invalidateQueries({ queryKey: ["followed-tools"] });
    },
  });
}

export function useRemoveFromWatchlist() {
  const queryClient = useQueryClient();
  const undoMutation = useAddToWatchlist();

  return useMutation({
    mutationFn: (toolId: string) => {
      const supabase = createClient();
      return removeFromWatchlist(supabase, toolId);
    },
    onMutate: async (toolId) => {
      await queryClient.cancelQueries({ queryKey: ["tool", toolId] });
      const previousTool = queryClient.getQueryData(["tool", toolId]);

      queryClient.setQueryData(["tool", toolId], (old: unknown) =>
        old && typeof old === "object" ? applyRemoveFromWatchlist(old) : old
      );

      return { previousTool };
    },
    onError: (_err, toolId, context) => {
      queryClient.setQueryData(["tool", toolId], context?.previousTool);
    },
    onSuccess: (_data, toolId, context) =>
      showToolToast(toolId, "remove-watchlist", context?.previousTool, async () => {
        await undoMutation.mutateAsync(toolId);
        refreshProfileLists(queryClient);
      }),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["watchlist"] });
    },
  });
}

export function useAddToOldStack() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (toolId: string) => {
      const supabase = createClient();
      return addToOldStack(supabase, toolId);
    },
    onMutate: async (toolId) => {
      await queryClient.cancelQueries({ queryKey: ["tool", toolId] });
      const previousTool = queryClient.getQueryData(["tool", toolId]);

      queryClient.setQueryData(["tool", toolId], (old: unknown) =>
        old && typeof old === "object" ? applyAddToOldStack(old) : old
      );

      return { previousTool };
    },
    onError: (_err, toolId, context) => {
      queryClient.setQueryData(["tool", toolId], context?.previousTool);
    },
    onSuccess: (_data, toolId, context) =>
      showToolToast(toolId, "add-old-stack", context?.previousTool),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["old-stack"] });
      queryClient.invalidateQueries({ queryKey: ["stack"] });
      queryClient.invalidateQueries({ queryKey: ["watchlist"] });
      queryClient.invalidateQueries({ queryKey: ["followed-tools"] });
    },
  });
}

export function useRemoveFromOldStack() {
  const queryClient = useQueryClient();
  const undoMutation = useAddToOldStack();

  return useMutation({
    mutationFn: (toolId: string) => {
      const supabase = createClient();
      return removeFromOldStack(supabase, toolId);
    },
    onMutate: async (toolId) => {
      await queryClient.cancelQueries({ queryKey: ["tool", toolId] });
      const previousTool = queryClient.getQueryData(["tool", toolId]);

      queryClient.setQueryData(["tool", toolId], (old: unknown) =>
        old && typeof old === "object" ? applyRemoveFromOldStack(old) : old
      );

      return { previousTool };
    },
    onError: (_err, toolId, context) => {
      queryClient.setQueryData(["tool", toolId], context?.previousTool);
    },
    onSuccess: (_data, toolId, context) =>
      showToolToast(toolId, "remove-old-stack", context?.previousTool, async () => {
        await undoMutation.mutateAsync(toolId);
        refreshProfileLists(queryClient);
      }),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["old-stack"] });
    },
  });
}

export function useFollowTool() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (toolId: string) => {
      const supabase = createClient();
      return followTool(supabase, toolId);
    },
    onMutate: async (toolId) => {
      await queryClient.cancelQueries({ queryKey: ["tool", toolId] });
      const previousTool = queryClient.getQueryData(["tool", toolId]);

      queryClient.setQueryData(["tool", toolId], (old: unknown) => {
        if (old && typeof old === "object") {
          return { ...old, is_followed: true };
        }
        return old;
      });

      return { previousTool };
    },
    onError: (_err, toolId, context) => {
      queryClient.setQueryData(["tool", toolId], context?.previousTool);
    },
    onSuccess: (_data, toolId, context) =>
      showToolToast(toolId, "follow", context?.previousTool),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["followed-tools"] });
    },
  });
}

export function useUnfollowTool() {
  const queryClient = useQueryClient();
  const undoMutation = useFollowTool();

  return useMutation({
    mutationFn: (toolId: string) => {
      const supabase = createClient();
      return unfollowTool(supabase, toolId);
    },
    onMutate: async (toolId) => {
      await queryClient.cancelQueries({ queryKey: ["tool", toolId] });
      const previousTool = queryClient.getQueryData(["tool", toolId]);

      queryClient.setQueryData(["tool", toolId], (old: unknown) => {
        if (old && typeof old === "object") {
          return { ...old, is_followed: false };
        }
        return old;
      });

      return { previousTool };
    },
    onError: (_err, toolId, context) => {
      queryClient.setQueryData(["tool", toolId], context?.previousTool);
    },
    onSuccess: (_data, toolId, context) =>
      showToolToast(toolId, "unfollow", context?.previousTool, async () => {
        await undoMutation.mutateAsync(toolId);
        refreshProfileLists(queryClient);
      }),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["followed-tools"] });
    },
  });
}