"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Njangi, NjangiFrequency, NjangiKind, NjangiOrder } from "@/lib/njangi";

type Person = { id: string; name: string; lbpayId: string; avatar: string } | null;

export type NjangiView = Omit<Njangi, "members" | "rounds" | "kind"> & {
  kind: NjangiKind;
  share: number;
  fullPot: number;
  isOwner: boolean;
  me: string;
  currentRound: number | null;
  members: Array<{ userId: string; joinedAt: string; user: Person; paidThisRound: boolean; missedRounds: number; saved: number }>;
  rounds: Array<Njangi["rounds"][number] & { beneficiary: Person }>;
};

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || "Something went wrong. Try again.") as Error & { retryAfter?: number };
    err.retryAfter = data.retryAfter;
    throw err;
  }
  return data as T;
}

const post = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export function useNjangis() {
  return useQuery({
    queryKey: ["njangis"],
    queryFn: () => call<{ njangis: NjangiView[] }>("/api/njangi"),
  });
}

export function useNjangi(id: string) {
  return useQuery({
    queryKey: ["njangi", id],
    queryFn: () => call<{ njangi: NjangiView }>(`/api/njangi/${encodeURIComponent(id)}`),
    refetchInterval: 30_000,
  });
}

export function useCreateNjangi() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      kind: NjangiKind;
      rounds?: number;
      name: string;
      amount: number;
      frequency: NjangiFrequency;
      maxMembers: number;
      order: NjangiOrder;
      coverCashOut: boolean;
    }) => call<{ njangi: NjangiView }>("/api/njangi", post({ action: "create", ...input })),
    onSuccess: () => client.invalidateQueries({ queryKey: ["njangis"] }),
  });
}

export function useJoinNjangi() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (code: string) => call<{ njangi: NjangiView }>("/api/njangi", post({ action: "join", code })),
    onSuccess: () => client.invalidateQueries({ queryKey: ["njangis"] }),
  });
}

export function useNjangiAction(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { action: "start" | "leave" | "release" | "pay"; pin?: string }) =>
      call<{ njangi: NjangiView; paidOut?: { beneficiaryId: string; amount: number } | null }>(
        `/api/njangi/${encodeURIComponent(id)}`,
        post(body),
      ),
    onSuccess: (data) => {
      client.setQueryData(["njangi", id], { njangi: data.njangi });
      client.invalidateQueries({ queryKey: ["njangis"] });
      client.invalidateQueries({ queryKey: ["me"] });
    },
  });
}
