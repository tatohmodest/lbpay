"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { MoneyPage } from "@/components/money-move";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { ACTION_ART } from "@/lib/assets";
import { cn } from "@/lib/cn";
import { formatDate, formatXAF } from "@/lib/format";
import { useCreateNjangi, useJoinNjangi, useNjangis, type NjangiView } from "@/lib/hooks/njangi";
import { useL } from "@/lib/i18n/use-i18n";
import { NJANGI, cashOutCover, frequencyWord, type NjangiFrequency, type NjangiKind, type NjangiOrder } from "@/lib/njangi";
import { useNotify } from "@/lib/notify";

const FREQS: Array<{ id: NjangiFrequency; en: string; fr: string }> = [
  { id: "weekly", en: "Weekly", fr: "Chaque semaine" },
  { id: "biweekly", en: "Every 2 weeks", fr: "Toutes les 2 semaines" },
  { id: "monthly", en: "Monthly", fr: "Chaque mois" },
];

export default function NjangiHomePage() {
  const L = useL();
  const list = useNjangis();
  const [creating, setCreating] = useState(false);
  const groups = list.data?.njangis || [];

  return (
    <MoneyPage
      title="Njangi"
      copy={L(
        "Save together. Everyone pays the same share each round, one member takes the whole pot, until everyone has had a turn.",
        "Épargnez ensemble. Chacun paie la même part à chaque tour, un membre prend toute la cagnotte, jusqu'à ce que tout le monde ait eu son tour.",
      )}
    >
      <div className="grid grid-cols-3 gap-2 text-center">
        {[
          { art: ACTION_ART.people, t: L("Gather your group", "Réunissez votre groupe") },
          { art: ACTION_ART.send, t: L("Pay your share from your wallet", "Payez votre part depuis le portefeuille") },
          { art: ACTION_ART.receive, t: L("The pot lands on your turn", "La cagnotte arrive à votre tour") },
        ].map((s) => (
          <div key={s.t} className="rounded-[1.25rem] bg-white p-3 ring-1 ring-line/80">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={s.art} alt="" className="mx-auto h-14 w-14 object-contain" />
            <p className="mt-1 text-xs font-semibold leading-4">{s.t}</p>
          </div>
        ))}
      </div>

      <JoinCard />

      {creating ? (
        <CreateCard onCancel={() => setCreating(false)} />
      ) : (
        <Button className="w-full" onClick={() => setCreating(true)}>
          {L("Start a njangi", "Lancer une njangi")}
        </Button>
      )}

      <section className="space-y-3">
        <h2 className="text-sm font-bold uppercase tracking-wide text-muted">{L("Your njangi groups", "Vos njangis")}</h2>
        {list.isLoading ? <p className="text-sm text-muted">{L("Loading…", "Chargement…")}</p> : null}
        {!list.isLoading && groups.length === 0 ? (
          <p className="rounded-[1.25rem] bg-white p-4 text-sm text-muted ring-1 ring-line/80">
            {L("No njangi yet. Start one, or join with a code from a friend.", "Aucune njangi. Lancez-en une, ou rejoignez avec un code.")}
          </p>
        ) : null}
        {groups.map((n) => (
          <GroupCard key={n.id} n={n} />
        ))}
      </section>
    </MoneyPage>
  );
}

function GroupCard({ n }: { n: NjangiView }) {
  const L = useL();
  const round = n.currentRound !== null ? n.rounds[n.currentRound] : null;
  const myTurn = n.rounds.find((r) => r.beneficiaryId === n.me);
  const paidMine = n.members.find((m) => m.userId === n.me)?.paidThisRound;
  return (
    <Link href={`/wallet/njangi/${n.id}`} className="block rounded-[1.25rem] bg-white p-4 ring-1 ring-line/80 transition hover:ring-brand/40">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-bold">{n.name}</p>
          <p className="text-xs text-muted">
            {formatXAF(n.share)} {L("each", "chacun")} · {L("every", "chaque")} {frequencyWord(n.frequency)} · {n.members.length}/{n.maxMembers}
          </p>
        </div>
        <span
          className={cn(
            "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold",
            n.status === "running" && (paidMine ? "bg-brand-soft text-brand-deep" : "bg-amber-100 text-amber-800"),
            n.status === "forming" && "bg-slate-100 text-slate-700",
            (n.status === "completed" || n.status === "cancelled") && "bg-slate-100 text-slate-500",
          )}
        >
          {n.status === "running"
            ? paidMine
              ? L("Paid", "Payé")
              : L("Pay your share", "Payez votre part")
            : n.status === "forming"
              ? L("Waiting to start", "En attente")
              : n.status === "completed"
                ? L("Finished", "Terminée")
                : L("Cancelled", "Annulée")}
        </span>
      </div>
      {round && n.kind === "together" ? (
        <p className="mt-2 text-xs text-muted">
          {L("Saving together", "Épargne commune")} · {L("collection day", "jour de collecte")} {formatDate(n.rounds[n.rounds.length - 1].dueAt)}
        </p>
      ) : round ? (
        <p className="mt-2 text-xs text-muted">
          {L("Round", "Tour")} {round.index + 1}: {round.beneficiaryId === n.me ? L("your turn", "votre tour") : round.beneficiary?.name} ·{" "}
          {L("due", "échéance")} {formatDate(round.dueAt)}
          {myTurn && round.beneficiaryId !== n.me ? ` · ${L("your turn", "votre tour")}: ${formatDate(myTurn.dueAt)}` : ""}
        </p>
      ) : null}
    </Link>
  );
}

function JoinCard() {
  const L = useL();
  const router = useRouter();
  const notify = useNotify();
  const join = useJoinNjangi();
  const [code, setCode] = useState("");
  return (
    <div className="flex gap-2 rounded-[1.25rem] bg-white p-3 ring-1 ring-line/80">
      <Input
        value={code}
        onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6))}
        placeholder={L("Join with a code, e.g. K7P2QD", "Rejoindre avec un code, ex. K7P2QD")}
        className="font-mono tracking-widest"
      />
      <Button
        disabled={code.length !== 6 || join.isPending}
        onClick={() =>
          join.mutate(code, {
            onSuccess: (d) => router.push(`/wallet/njangi/${d.njangi.id}`),
            onError: (e) => notify.error(L("Couldn't join", "Impossible de rejoindre"), e.message),
          })
        }
      >
        {L("Join", "Rejoindre")}
      </Button>
    </div>
  );
}

function CreateCard({ onCancel }: { onCancel: () => void }) {
  const L = useL();
  const router = useRouter();
  const notify = useNotify();
  const create = useCreateNjangi();
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("10000");
  const [members, setMembers] = useState("10");
  const [frequency, setFrequency] = useState<NjangiFrequency>("monthly");
  const [order, setOrder] = useState<NjangiOrder>("draw");
  const [cover, setCover] = useState(true);
  const [kind, setKind] = useState<NjangiKind>("rotating");
  const [rounds, setRounds] = useState("12");

  const a = Math.max(0, Number(amount) || 0);
  const rCount = Math.max(0, Number(rounds) || 0);
  const together = kind === "together";
  const m = Math.max(0, Number(members) || 0);
  const extra = cover ? cashOutCover(a) : 0;

  return (
    <div className="space-y-4 rounded-[1.5rem] bg-white p-5 ring-1 ring-line/80">
      <div className="grid grid-cols-2 gap-2">
        {(
          [
            { id: "rotating", en: "Take turns", fr: "Chacun son tour", hint: L("One member takes the whole pot each round", "Un membre prend toute la cagnotte à chaque tour") },
            { id: "together", en: "Save together", fr: "Épargner ensemble", hint: L("Everyone collects their savings on the same day", "Chacun récupère son épargne le même jour") },
          ] as const
        ).map((k) => (
          <button
            key={k.id}
            type="button"
            onClick={() => setKind(k.id)}
            className={cn("rounded-2xl border px-3 py-2 text-left", kind === k.id ? "border-brand bg-brand text-white" : "border-line")}
          >
            <span className="block text-sm font-bold">{L(k.en, k.fr)}</span>
            <span className={cn("block text-[11px]", kind === k.id ? "text-white/85" : "text-muted")}>{k.hint}</span>
          </button>
        ))}
      </div>
      <Field label={L("Name", "Nom")}>
        <Input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder={L("Family njangi", "Njangi de la famille")} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={L("Share per round (XAF)", "Part par tour (XAF)")}>
          <Input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))} />
        </Field>
        <Field label={L("Members", "Membres")}>
          <Input inputMode="numeric" value={members} onChange={(e) => setMembers(e.target.value.replace(/\D/g, ""))} />
        </Field>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {FREQS.map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setFrequency(f.id)}
            className={cn("rounded-2xl border px-2 py-2 text-xs font-semibold", frequency === f.id ? "border-ink bg-ink text-white" : "border-line")}
          >
            {L(f.en, f.fr)}
          </button>
        ))}
      </div>
      {together ? (
        <Field label={L(`How many rounds before collection day`, `Nombre de tours avant le jour de collecte`)}>
          <Input inputMode="numeric" value={rounds} onChange={(e) => setRounds(e.target.value.replace(/\D/g, ""))} />
        </Field>
      ) : null}
      <div className={cn("grid grid-cols-2 gap-2", together && "hidden")}>
        {(
          [
            { id: "draw", en: "Fair draw", fr: "Tirage au sort", hint: L("LBPay draws the order when you start", "LBPay tire l'ordre au démarrage") },
            { id: "join", en: "Join order", fr: "Ordre d'arrivée", hint: L("First to join collects first", "Le premier inscrit reçoit en premier") },
          ] as const
        ).map((o) => (
          <button
            key={o.id}
            type="button"
            onClick={() => setOrder(o.id)}
            className={cn("rounded-2xl border px-3 py-2 text-left", order === o.id ? "border-ink bg-ink text-white" : "border-line")}
          >
            <span className="block text-sm font-bold">{L(o.en, o.fr)}</span>
            <span className={cn("block text-[11px]", order === o.id ? "text-white/80" : "text-muted")}>{o.hint}</span>
          </button>
        ))}
      </div>
      <label className="flex items-start gap-3 rounded-2xl bg-brand-soft p-3 text-sm">
        <input type="checkbox" className="mt-1" checked={cover} onChange={(e) => setCover(e.target.checked)} />
        <span>
          <span className="font-bold">{L("Cover the cash-out", "Couvrir le retrait")}</span>
          <span className="block text-muted">
            {L(
              together
                ? `Each member adds ${formatXAF(cashOutCover(a))} a round, so on collection day they can send their savings to MTN or Orange and still get ${formatXAF(a * rCount)}.`
                : `Each member adds ${formatXAF(cashOutCover(a))}, so whoever collects can send the whole pot to MTN or Orange and still get ${formatXAF(a * m)}.`,
              together
                ? `Chaque membre ajoute ${formatXAF(cashOutCover(a))} par tour, pour envoyer son épargne vers MTN ou Orange le jour de collecte et toucher ${formatXAF(a * rCount)}.`
                : `Chaque membre ajoute ${formatXAF(cashOutCover(a))}, pour que celui qui reçoit puisse envoyer toute la cagnotte vers MTN ou Orange et toucher ${formatXAF(a * m)}.`,
            )}
          </span>
        </span>
      </label>
      <div className="rounded-2xl bg-paper p-3 text-sm">
        <p>
          {L("Each member pays", "Chaque membre paie")} <b>{formatXAF(a + extra)}</b> {L("every", "chaque")} {frequencyWord(frequency)}.
        </p>
        {together ? (
          <p>
            {L("On collection day each member gets", "Le jour de collecte, chaque membre reçoit")} <b>{formatXAF((a + extra) * rCount)}</b>{" "}
            {L(`after ${rCount} rounds`, `après ${rCount} tours`)}. {L("Paying shares between LBPay wallets is free.", "Payer sa part entre portefeuilles LBPay est gratuit.")}
          </p>
        ) : (
          <p>
            {L("Each turn collects", "Chaque tour reçoit")} <b>{formatXAF((a + extra) * m)}</b>. {L("Paying shares between LBPay wallets is free.", "Payer sa part entre portefeuilles LBPay est gratuit.")}
          </p>
        )}
      </div>
      <div className="flex gap-2">
        <Button variant="secondary" onClick={onCancel}>
          {L("Cancel", "Annuler")}
        </Button>
        <Button
          className="flex-1"
          disabled={create.isPending || name.trim().length < 2 || a < NJANGI.minAmount || m < NJANGI.minMembers || (together && rCount < 1)}
          onClick={() =>
            create.mutate(
              { kind, rounds: together ? rCount : undefined, name, amount: a, frequency, maxMembers: m, order, coverCashOut: cover },
              {
                onSuccess: (d) => router.push(`/wallet/njangi/${d.njangi.id}`),
                onError: (e) => notify.error(L("Couldn't create", "Création impossible"), e.message),
              },
            )
          }
        >
          {L("Create and invite", "Créer et inviter")}
        </Button>
      </div>
    </div>
  );
}
