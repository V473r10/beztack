import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { adminApi, adminUrl } from "@/lib/admin-api";
import { requestJson } from "@/lib/api-client";
import { queryKeys } from "@/lib/query-keys";
import { quotaChangePreview } from "./helpers";
import type { QuotaChangePreview, SyncedPlanView, TierChoice } from "./types";

export function useSyncStatusQuery() {
  return useQuery({
    queryKey: queryKeys.admin.plansSync(),
    queryFn: async () => {
      return requestJson<{ plans: SyncedPlanView[]; provider: string; tiers: TierChoice[] }>(
        adminUrl(adminApi.planSyncStatus),
      );
    },
  });
}

export function useSyncMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      planId,
      direction,
    }: {
      planId: string;
      direction: "push-to-provider" | "pull-from-provider";
    }) => {
      return requestJson(adminUrl(adminApi.planSync), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planId, direction }),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.plansSync() });
      toast.success("Plan synced successfully");
    },
    onError: () => {
      toast.error("Failed to sync plan");
    },
  });
}

export function useImportMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      remoteProductId,
      canonicalTierId,
      displayOrder,
    }: {
      remoteProductId: string;
      canonicalTierId?: string;
      displayOrder?: number;
    }) => {
      return requestJson(adminUrl(adminApi.planImport), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          remoteProductId,
          canonicalTierId,
          displayOrder,
        }),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.plansSync() });
      toast.success("Plan imported successfully");
    },
    onError: () => {
      toast.error("Failed to import plan");
    },
  });
}

export function useCreatePlanMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: Record<string, unknown>) => {
      return requestJson(adminUrl(adminApi.planCreate), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.plansSync() });
      toast.success("Plan created successfully");
    },
    onError: () => {
      toast.error("Failed to create plan");
    },
  });
}

export function useDeletePlanMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (planId: string) => {
      return requestJson(adminUrl(adminApi.planDelete, { id: planId }), {
        method: "DELETE",
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.plansSync() });
      toast.success("Plan deleted successfully");
    },
    onError: () => {
      toast.error("Failed to delete plan");
    },
  });
}

export function useUpdatePlanMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ planId, data }: { planId: string; data: Record<string, unknown> }) => {
      return requestJson(adminUrl(adminApi.planUpdate, { id: planId }), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.plansSync() });
      toast.success("Plan updated successfully");
    },
    onError: (error) => {
      // Lowered Storage quotas wait for the App admin's confirmation, not a retry.
      if (quotaChangePreview(error)) {
        return;
      }
      toast.error("Failed to update plan");
    },
  });
}

/**
 * Saves changes to a plan. Changes that lower Storage quotas are held in
 * `preview` until the App admin confirms or cancels them.
 */
export function usePlanSave(planId: string, onSaved?: () => void) {
  const mutation = useUpdatePlanMutation();
  const [held, setHeld] = useState<{
    data: Record<string, unknown>;
    preview: QuotaChangePreview;
  } | null>(null);

  const save = (data: Record<string, unknown>) => {
    mutation.mutate(
      { planId, data },
      {
        onSuccess: () => onSaved?.(),
        onError: (error) => {
          const preview = quotaChangePreview(error);
          if (preview) {
            setHeld({ data, preview });
          }
        },
      },
    );
  };

  return {
    save,
    isPending: mutation.isPending,
    preview: held?.preview ?? null,
    confirm: () => held && save({ ...held.data, confirm: true }),
    cancel: () => setHeld(null),
  };
}
