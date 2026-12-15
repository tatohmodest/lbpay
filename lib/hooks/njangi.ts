"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Njangi, NjangiFrequency, NjangiGeo, NjangiKind, NjangiOrder, NjangiResidence, NjangiTrust } from "@/lib/njangi";

type Person = { id: string; name: string; lbpayId: string; avatar: string } | null;

type Place = { residence: NjangiResidence | null; geo: NjangiGeo | null };

export type NjangiView = Omit<Njangi, "members" | "rounds" | "kind" | "fundLog" | "manualOrder" | "requests"> & {
  pending: boolean;
  approveJoins: boolean;
  protectEarly: boolean;
  requests: Array<Place & { userId: string; hands: number; requestedAt: string; user: Person; trust: NjangiTrust }>;
  kind: NjangiKind;
  share: number;
  myPayment: number;
  fullPot: number;
  maxBid: number;
  fund: number;
  solidarity: number;
  isOwner: boolean;
  me: string;
  canBid: boolean;
  topBid: { amount: number; userId: string; user: Person } | null;
  bidCount: number;
  manualOrder: string[] | null;
  fundLog: Array<{ at: string; userId: string; amount: number; note: string; user: Person }>;
  currentRound: number | null;
  overdue: boolean;
  members: Array<Place & {
    trust: NjangiTrust;
    userId: string;
    joinedAt: string;
    hands: number;
    user: Person;
    paidThisRound: boolean;
    saved: number;
    collected: number;
    missedRounds: number;
  }>;
  rounds: Array<Omit<Njangi["rounds"][number], "bids"> & { beneficiary: Person }>;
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
    refetchInterval: 20_000,
  });
}

export type NjangiCreateInput = {
  kind: NjangiKind;
  rounds?: number;
  name: string;
  amount: number;
  frequency: NjangiFrequency;
  maxMembers: number;
  order: NjangiOrder;
  coverCashOut: boolean;
  solidarity: number;
  hands: number;
  approveJoins: boolean;
  protectEarly: boolean;
  residence: NjangiResidence;
  geo: Omit<NjangiGeo, "at"> | null;
};

export function useCreateNjangi() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: NjangiCreateInput) => call<{ njangi: NjangiView }>("/api/njangi", post({ action: "create", ...input })),
    onSuccess: () => client.invalidateQueries({ queryKey: ["njangis"] }),
  });
}

export function useJoinNjangi() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: { code: string; hands: number; residence: NjangiResidence; geo: Omit<NjangiGeo, "at"> | null }) => call<{ njangi: NjangiView }>("/api/njangi", post({ action: "join", ...input })),
    onSuccess: () => client.invalidateQueries({ queryKey: ["njangis"] }),
  });
}

export type NjangiAction =
  | { action: "start" | "leave" | "release" }
  | { action: "pay"; pin: string }
  | { action: "bid"; amount: number }
  | { action: "hands"; hands: number }
  | { action: "accept" | "decline"; to: string }
  | { action: "order"; order: string[] }
  | { action: "grant"; to: string; amount: number; note: string; pin: string };

export function useNjangiAction(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: NjangiAction) =>
      call<{ njangi: NjangiView; paidOut?: { beneficiaryId: string; amount: number } | null }>(`/api/njangi/${encodeURIComponent(id)}`, post(body)),
    onSuccess: (data) => {
      client.setQueryData(["njangi", id], { njangi: data.njangi });
      client.invalidateQueries({ queryKey: ["njangis"] });
      client.invalidateQueries({ queryKey: ["me"] });
    },
  });
}
