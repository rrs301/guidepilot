"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { GuideStatus } from "@/lib/guide-meta";

export type GuideItem = {
  id: string;
  title: string;
  status: GuideStatus;
  coverImageUrl: string | null;
  isFavorite: boolean;
  stepCount: number;
  createdAt: string;
  updatedAt: string;
};

export const guidesKey = ["guides"] as const;

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: init?.body ? { "Content-Type": "application/json" } : undefined,
  }).catch(() => {
    throw new Error("We couldn't reach GuidePilot. Check your connection and try again.");
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error ?? "Something went wrong. Please try again.");
  }
  return (res.status === 204 ? null : res.json()) as Promise<T>;
}

export function useGuides() {
  return useQuery({
    queryKey: guidesKey,
    queryFn: () => request<GuideItem[]>("/api/guides"),
  });
}

/** Creates a draft guide (with steps) from a template and adds it to the cached list. */
export function useCreateFromTemplate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (templateId: string) =>
      request<GuideItem>(`/api/templates/${templateId}/use`, { method: "POST" }),
    onSuccess: (guide) => {
      queryClient.setQueryData<GuideItem[]>(guidesKey, (old) => (old ? [guide, ...old] : old));
      void queryClient.invalidateQueries({ queryKey: guidesKey });
    },
  });
}

export type GenerateGuideInput = {
  goal?: string;
  startUrl?: string;
  language: string;
  level: string;
};

export type GeneratedGuide = GuideItem & {
  steps: { id: string; position: number; title: string; instruction: string | null; expectedResult: string | null }[];
};

/** Asks the AI to write the steps for a goal, saves the guide and adds it to the cached list. */
export function useGenerateGuide() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: GenerateGuideInput) =>
      request<GeneratedGuide>("/api/guides/generate", { method: "POST", body: JSON.stringify(input) }),
    onSuccess: (generated) => {
      const guide: GuideItem = { ...generated };
      delete (guide as Partial<GeneratedGuide>).steps;
      queryClient.setQueryData<GuideItem[]>(guidesKey, (old) => (old ? [guide, ...old] : old));
      void queryClient.invalidateQueries({ queryKey: guidesKey });
    },
  });
}

type GuideChanges = { title?: string; isFavorite?: boolean };

const editKey = ["guides", "edit"] as const;

/** Refetch only after the last running edit, so an early refetch can't undo a later optimistic change. */
function settle(queryClient: ReturnType<typeof useQueryClient>) {
  if (queryClient.isMutating({ mutationKey: editKey }) === 1) {
    return queryClient.invalidateQueries({ queryKey: guidesKey });
  }
}

/** Rename or favorite: the list changes at once and rolls back if the server refuses. */
export function useUpdateGuide() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: editKey,
    mutationFn: ({ id, changes }: { id: string; changes: GuideChanges }) =>
      request<GuideItem>(`/api/guides/${id}`, { method: "PATCH", body: JSON.stringify(changes) }),
    onMutate: async ({ id, changes }) => {
      await queryClient.cancelQueries({ queryKey: guidesKey });
      const previous = queryClient.getQueryData<GuideItem[]>(guidesKey);
      queryClient.setQueryData<GuideItem[]>(guidesKey, (old) =>
        old?.map((g) =>
          g.id === id
            ? {
                ...g,
                ...changes,
                ...(changes.title !== undefined && { updatedAt: new Date().toISOString() }),
              }
            : g,
        ),
      );
      return { previous };
    },
    onError: (_error, _vars, context) => {
      if (context?.previous) queryClient.setQueryData(guidesKey, context.previous);
    },
    onSettled: () => settle(queryClient),
  });
}

/** Delete: the guide disappears at once and comes back if the server refuses. */
export function useDeleteGuide() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: editKey,
    mutationFn: (id: string) => request<null>(`/api/guides/${id}`, { method: "DELETE" }),
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: guidesKey });
      const previous = queryClient.getQueryData<GuideItem[]>(guidesKey);
      queryClient.setQueryData<GuideItem[]>(guidesKey, (old) => old?.filter((g) => g.id !== id));
      return { previous };
    },
    onError: (_error, _id, context) => {
      if (context?.previous) queryClient.setQueryData(guidesKey, context.previous);
    },
    onSettled: () => settle(queryClient),
  });
}
