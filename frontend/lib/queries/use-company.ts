"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { createClient } from "@/utils/supabase/client";
import { retryAdminQuery } from "@/lib/admin-retry";
import {
  acceptMember,
  acceptToolLink,
  approveVerification,
  autocompleteCompany,
  getManageView,
  getManagedCompanies,
  getMyCompanies,
  getPendingVerifications,
  getToolCompanies,
  getToolCompanyLinks,
  inviteMember,
  joinCompany,
  proposeToolLink,
  rejectVerification,
  removeMember,
  removeToolLink,
  requestVerification,
  setAccountType,
  setMemberRole,
  type AccountType,
} from "@/lib/company";

/**
 * Every company mutation can change what several views show (the viewer's
 * own /me, the settings tabs, a profile's server-rendered sidebar, a tool
 * page), so on success they invalidate the whole "company" key, /me, and
 * refresh the server components.
 */
function useCompanyMutation<V>(fn: (vars: V) => Promise<void>, success?: string) {
  const queryClient = useQueryClient();
  const router = useRouter();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["company"] });
      queryClient.invalidateQueries({ queryKey: ["auth"] });
      router.refresh();
      if (success) toast.success(success);
    },
    onError: (error: Error) => {
      toast.error(error.message || "Something went wrong");
    },
  });
}

const sb = () => createClient();

// --- Queries --------------------------------------------------------------

export function useMyCompanies(enabled = true) {
  return useQuery({
    queryKey: ["company", "mine"],
    queryFn: () => getMyCompanies(sb()),
    enabled,
  });
}

export function useManagedCompanies(enabled = true) {
  return useQuery({
    queryKey: ["company", "managed"],
    queryFn: () => getManagedCompanies(sb()),
    enabled,
  });
}

export function useManageView(companyId: string | undefined) {
  return useQuery({
    queryKey: ["company", "manage", companyId],
    queryFn: () => getManageView(sb(), companyId!),
    enabled: !!companyId,
  });
}

export function useCompanyAutocomplete(query: string) {
  const q = query.trim();
  return useQuery({
    queryKey: ["company", "autocomplete", q],
    queryFn: () => autocompleteCompany(q),
    enabled: q.length >= 2,
    staleTime: 60 * 1000,
  });
}

export function useToolCompanies(toolId: string) {
  return useQuery({
    queryKey: ["company", "tool", toolId],
    queryFn: () => getToolCompanies(toolId),
  });
}

export function useToolCompanyLinks(toolId: string, enabled: boolean) {
  return useQuery({
    queryKey: ["company", "tool-links", toolId],
    queryFn: () => getToolCompanyLinks(sb(), toolId),
    enabled,
  });
}

export function usePendingVerifications() {
  return useQuery({
    queryKey: ["company", "admin", "verifications"],
    queryFn: () => getPendingVerifications(sb()),
    retry: retryAdminQuery,
  });
}

// --- Mutations ------------------------------------------------------------

export function useSetAccountType() {
  return useCompanyMutation((type: AccountType) => setAccountType(sb(), type));
}

export function useRequestVerification() {
  return useCompanyMutation((companyId: string) => requestVerification(sb(), companyId), "Verification requested");
}

export function useInviteMember() {
  return useCompanyMutation(
    ({ companyId, username }: { companyId: string; username: string }) => inviteMember(sb(), companyId, username),
    "Invite sent",
  );
}

export function useJoinCompany() {
  return useCompanyMutation((companyId: string) => joinCompany(sb(), companyId), "Request sent");
}

export function useAcceptMember() {
  return useCompanyMutation(
    ({ companyId, personId }: { companyId: string; personId: string }) => acceptMember(sb(), companyId, personId),
    "Accepted",
  );
}

export function useRemoveMember() {
  return useCompanyMutation(({ companyId, personId }: { companyId: string; personId: string }) =>
    removeMember(sb(), companyId, personId),
  );
}

export function useSetMemberRole() {
  return useCompanyMutation(
    ({ companyId, personId, role }: { companyId: string; personId: string; role: "member" | "manager" }) =>
      setMemberRole(sb(), companyId, personId, role),
    "Role updated",
  );
}

export function useProposeToolLink() {
  return useCompanyMutation(
    ({ companyId, toolId }: { companyId: string; toolId: string }) => proposeToolLink(sb(), companyId, toolId),
    "Link proposed",
  );
}

export function useAcceptToolLink() {
  return useCompanyMutation(
    ({ companyId, toolId }: { companyId: string; toolId: string }) => acceptToolLink(sb(), companyId, toolId),
    "Linked",
  );
}

export function useRemoveToolLink() {
  return useCompanyMutation(({ companyId, toolId }: { companyId: string; toolId: string }) =>
    removeToolLink(sb(), companyId, toolId),
  );
}

export function useApproveVerification() {
  return useCompanyMutation((profileId: string) => approveVerification(sb(), profileId), "Company verified");
}

export function useRejectVerification() {
  return useCompanyMutation(
    ({ profileId, reason }: { profileId: string; reason: string }) => rejectVerification(sb(), profileId, reason),
    "Rejection sent",
  );
}
