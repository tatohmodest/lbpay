"use client";

import { use, useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { AppImg } from "@/components/app-img";
import { ConfirmSheet } from "@/components/confirm-sheet";
import { MoneyPage } from "@/components/money-move";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/cn";
import { formatDate, formatXAF } from "@/lib/format";
import { useNjangi, useNjangiAction, type NjangiAction, type NjangiView } from "@/lib/hooks/njangi";
import { useL } from "@/lib/i18n/use-i18n";
import { frequencyWord } from "@/lib/njangi";
import { useNotify } from "@/lib/notify";
import { isPinError, readPinFail } from "@/lib/pin-fail";
import { TrustBadge, mapLink } from "@/components/njangi-trust";

type Pin = { kind: "pay" } | { kind: "grant"; to: string; amount: number; note: string };

export default function NjangiPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const L = useL();
  const notify = useNotify();
  const q = useNjangi(id);
  const act = useNjangiAction(id);
  const [pin, setPin] = useState<Pin | null>(null);
  const [pinError, setPinError] = useState("");
  const [lockedUntil, setLockedUntil] = useState(0);
  const n = q.data?.njangi;

  if (!n) {
    return (
      <MoneyPage title="Njangi" copy="" backHref="/wallet/njangi" trust={false}>
        <p className="text-sm text-muted">{q.isError ? L("Njangi not found.", "Njangi introuvable.") : L("Loading…", "Chargement…")}</p>
      </MoneyPage>
    );
  }

  const run = (body: NjangiAction, done: string) =>
    act.mutate(body, { onSuccess: () => notify.success(done, ""), onError: (e) => notify.error(L("Not done", "Échec"), e.message) });

  const kindName = n.kind === "together" ? L("Save together", "Épargne commune") : n.kind === "bidding" ? L("Bidding", "Enchères") : L("Take turns", "Chacun son tour");

  return (
    <MoneyPage
      title={n.name}
      copy={`${kindName} · ${formatXAF(n.share)} ${L("per hand", "par main")} · ${L("every", "chaque")} ${frequencyWord(n.frequency)} · ${n.members.length}/${n.maxMembers} ${L("members", "membres")}`}
      backHref="/wallet/njangi"
      trust={false}
    >
      {n.pending ? (
        <div className="space-y-3 rounded-[1.5rem] bg-white p-5 text-sm ring-1 ring-line/80">
          <p className="font-bold">{L("Waiting for the organiser", "En attente de l'organisateur")}</p>
          <p className="text-muted">
            {L(
              "Your request was sent. The organiser checks each member before letting them in. You'll get a notification.",
              "Votre demande est envoyée. L'organisateur vérifie chaque membre avant de l'accepter. Vous recevrez une notification.",
            )}
          </p>
          <Button variant="ghost" className="w-full" onClick={() => run({ action: "leave" }, L("Request withdrawn", "Demande retirée"))}>
            {L("Withdraw my request", "Retirer ma demande")}
          </Button>
        </div>
      ) : null}
      {!n.pending ? (
        <div className="flex flex-wrap gap-2 text-[11px] font-semibold">
          <span className="rounded-full bg-sky-100 px-2 py-0.5 text-sky-800">{L("Every member ID-verified", "Chaque membre vérifié")}</span>
          {n.approveJoins ? <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-700">{L("Organiser approves joins", "L'organisateur approuve les entrées")}</span> : null}
          {n.protectEarly && n.kind !== "together" ? (
            <span className="rounded-full bg-brand-soft px-2 py-0.5 text-brand-deep">{L("Early turns protected", "Premiers tours protégés")}</span>
          ) : null}
        </div>
      ) : null}
      {n.isOwner && n.requests.length ? <Requests n={n} run={run} busy={act.isPending} /> : null}
      {n.status === "forming" && !n.pending ? <Forming n={n} run={run} busy={act.isPending} /> : null}
      {n.status === "running" ? <Running n={n} run={run} busy={act.isPending} onPay={() => setPin({ kind: "pay" })} /> : null}
      {n.status === "completed" ? (
        <p className="rounded-[1.25rem] bg-brand-soft p-4 text-sm font-semibold text-brand-deep">
          {n.kind === "together"
            ? L("Collection day is done: everyone's savings are in their wallets.", "Le jour de collecte est passé : l'épargne de chacun est dans son portefeuille.")
            : L("This njangi is finished: everyone has collected.", "Cette njangi est terminée : chacun a reçu.")}
        </p>
      ) : null}
      {n.solidarity > 0 ? <Fund n={n} onGrant={(to, amount, note) => setPin({ kind: "grant", to, amount, note })} /> : null}
      {!n.pending ? <Members n={n} /> : null}
      {n.rounds.length ? <Schedule n={n} /> : null}

      <ConfirmSheet
        open={pin !== null}
        title={pin?.kind === "grant" ? L("Give from the solidarity fund", "Donner de la caisse de secours") : L("Pay your njangi share", "Payer votre part")}
        subtitle={n.name}
        amount={pin?.kind === "grant" ? pin.amount : n.myPayment}
        details={
          pin?.kind === "grant"
            ? [
                { label: L("To", "Pour"), value: n.members.find((m) => m.userId === pin.to)?.user?.name || "" },
                { label: L("Reason", "Raison"), value: pin.note },
              ]
            : [
                { label: L("Round", "Tour"), value: `${(n.currentRound ?? 0) + 1}` },
                ...(n.solidarity ? [{ label: L("Includes solidarity fund", "Dont caisse de secours"), value: formatXAF(n.solidarity * (n.members.find((m) => m.userId === n.me)?.hands || 1)) }] : []),
                { label: L("Fee", "Frais"), value: L("None", "Aucun") },
              ]
        }
        loading={act.isPending}
        error={pinError}
        lockedUntil={lockedUntil}
        confirmLabel={L("Enter PIN to confirm", "Saisissez votre PIN pour confirmer")}
        onClose={() => setPin(null)}
        onConfirm={(code) => {
          if (!pin) return;
          setPinError("");
          const body: NjangiAction = pin.kind === "grant" ? { action: "grant", to: pin.to, amount: pin.amount, note: pin.note, pin: code } : { action: "pay", pin: code };
          act.mutate(body, {
            onSuccess: (d) => {
              setPin(null);
              notify.success(
                pin.kind === "grant"
                  ? L("Sent from the fund", "Envoyé depuis la caisse")
                  : d.paidOut
                    ? L("Everyone paid: round closed", "Tout le monde a payé : tour clôturé")
                    : L("Share paid", "Part payée"),
                "",
              );
            },
            onError: (err) => {
              const f = readPinFail(err);
              setPinError(f.error);
              setLockedUntil(f.lockedUntil);
              if (!isPinError(f.error)) notify.error(L("Not done", "Échec"), f.error);
            },
          });
        }}
      />
    </MoneyPage>
  );
}

type Run = (body: NjangiAction, done: string) => void;

function Forming({ n, run, busy }: { n: NjangiView; run: Run; busy: boolean }) {
  const L = useL();
  const [copied, setCopied] = useState(false);
  const me = n.members.find((m) => m.userId === n.me);
  const invite = L(
    `Join my njangi "${n.name}" on LBPay: ${formatXAF(n.share)} every ${frequencyWord(n.frequency)}. Code: ${n.code}`,
    `Rejoins ma njangi « ${n.name} » sur LBPay : ${formatXAF(n.share)} chaque ${frequencyWord(n.frequency)}. Code : ${n.code}`,
  );
  const needsOrder = n.kind === "rotating" && n.order === "manual";
  return (
    <div className="space-y-3 rounded-[1.5rem] bg-white p-5 ring-1 ring-line/80">
      <p className="text-sm text-muted">{L("Invite your members with this code", "Invitez vos membres avec ce code")}</p>
      <p className="text-center font-mono text-4xl font-black tracking-[0.3em]">{n.code}</p>
      <div className="flex gap-2">
        <Button
          variant="secondary"
          className="flex-1"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(invite);
              setCopied(true);
            } catch {
              /* the code is on screen */
            }
          }}
        >
          {copied ? L("Copied", "Copié") : L("Copy invite", "Copier l'invitation")}
        </Button>
        <a
          className="flex h-11 flex-1 items-center justify-center rounded-full bg-[#25D366] text-sm font-bold text-white"
          href={`https://wa.me/?text=${encodeURIComponent(invite)}`}
          target="_blank"
          rel="noreferrer"
        >
          WhatsApp
        </a>
      </div>
      {me ? (
        <div className="flex items-center gap-2 text-sm">
          <span className="font-semibold">{L("Your hands", "Vos mains")}</span>
          {[1, 2, 3].map((h) => (
            <button
              key={h}
              type="button"
              disabled={busy}
              onClick={() => run({ action: "hands", hands: h }, L("Hands updated", "Mains mises à jour"))}
              className={cn("h-9 w-9 rounded-full border font-bold", me.hands === h ? "border-ink bg-ink text-white" : "border-line")}
            >
              {h}
            </button>
          ))}
          <span className="text-xs text-muted">
            {L("you pay", "vous payez")} {formatXAF(n.myPayment)}
          </span>
        </div>
      ) : null}
      {needsOrder && n.isOwner ? <OrderEditor n={n} run={run} busy={busy} /> : null}
      {n.isOwner ? (
        <Button
          className="w-full"
          disabled={n.members.length < 2 || busy || (needsOrder && !n.manualOrder)}
          onClick={() => run({ action: "start" }, L("Njangi started", "Njangi lancée"))}
        >
          {needsOrder && !n.manualOrder
            ? L("Save the turn order to start", "Enregistrez l'ordre pour lancer")
            : n.kind === "rotating" && n.order === "draw"
              ? L(`Start and draw the order (${n.members.length} members)`, `Lancer et tirer l'ordre (${n.members.length} membres)`)
              : L(`Start (${n.members.length} members)`, `Lancer (${n.members.length} membres)`)}
        </Button>
      ) : (
        <p className="text-center text-xs text-muted">{L("The organiser starts the njangi when everyone has joined.", "L'organisateur lance la njangi quand tout le monde a rejoint.")}</p>
      )}
      <Button variant="ghost" className="w-full" onClick={() => run({ action: "leave" }, n.isOwner ? L("Njangi cancelled", "Njangi annulée") : L("You left", "Vous avez quitté"))}>
        {n.isOwner ? L("Cancel this njangi", "Annuler cette njangi") : L("Leave", "Quitter")}
      </Button>
    </div>
  );
}

/** The organiser arranges the turns: each member appears once per hand. */
function OrderEditor({ n, run, busy }: { n: NjangiView; run: Run; busy: boolean }) {
  const L = useL();
  const slots = n.members.flatMap((m) => Array.from({ length: m.hands }, () => m.userId));
  const [order, setOrder] = useState<string[]>(n.manualOrder && n.manualOrder.length === slots.length ? n.manualOrder : slots);
  const person = (uid: string) => n.members.find((m) => m.userId === uid)?.user;
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= order.length) return;
    const next = [...order];
    [next[i], next[j]] = [next[j], next[i]];
    setOrder(next);
  };
  return (
    <div className="rounded-2xl bg-paper p-3">
      <p className="mb-2 text-sm font-bold">{L("Turn order", "Ordre des tours")}</p>
      <ol className="space-y-1.5">
        {order.map((uid, i) => (
          <li key={`${uid}-${i}`} className="flex items-center gap-2 rounded-xl bg-white px-3 py-2 text-sm">
            <b className="w-6">{i + 1}.</b>
            <span className="flex-1 truncate">{person(uid)?.name || uid}</span>
            <button type="button" aria-label="Up" onClick={() => move(i, -1)} className="rounded-full p-1 hover:bg-paper">
              <ArrowUp className="size-4" />
            </button>
            <button type="button" aria-label="Down" onClick={() => move(i, 1)} className="rounded-full p-1 hover:bg-paper">
              <ArrowDown className="size-4" />
            </button>
          </li>
        ))}
      </ol>
      <Button size="sm" className="mt-2 w-full" disabled={busy} onClick={() => run({ action: "order", order }, L("Order saved", "Ordre enregistré"))}>
        {L("Save this order", "Enregistrer cet ordre")}
      </Button>
    </div>
  );
}

function Running({ n, run, busy, onPay }: { n: NjangiView; run: Run; busy: boolean; onPay: () => void }) {
  const L = useL();
  const [bid, setBid] = useState("");
  const round = n.currentRound !== null ? n.rounds[n.currentRound] : null;
  if (!round) return null;
  const me = n.members.find((m) => m.userId === n.me);
  const paidCount = round.paid.length;
  const everyone = paidCount >= n.members.length;
  const overdue = n.overdue;
  const collectionDay = n.rounds[n.rounds.length - 1].dueAt;

  return (
    <div className="space-y-3 rounded-[1.5rem] bg-ink p-5 text-white">
      <p className="text-xs font-bold uppercase tracking-wide text-white/70">
        {L("Round", "Tour")} {round.index + 1} {L("of", "sur")} {n.rounds.length} · {L("due", "échéance")} {formatDate(round.dueAt)}
      </p>
      {n.kind === "together" ? (
        <div>
          <p className="text-lg font-black">
            {L("Saving together", "Épargne commune")} · {L("collection day", "jour de collecte")} {formatDate(collectionDay)}
          </p>
          <p className="text-sm text-white/70">
            {L("Your savings", "Votre épargne")}: {formatXAF(me?.saved || 0)} · {paidCount}/{n.members.length} {L("paid this round", "ont payé ce tour")}
          </p>
        </div>
      ) : n.kind === "bidding" ? (
        <div>
          <p className="text-lg font-black">
            {n.topBid
              ? `${L("Top bid", "Meilleure offre")}: ${formatXAF(n.topBid.amount)} · ${n.topBid.userId === n.me ? L("you", "vous") : n.topBid.user?.name}`
              : L("No bid yet: bid to collect this round", "Pas encore d'offre : enchérissez pour recevoir ce tour")}
          </p>
          <p className="text-sm text-white/70">
            {formatXAF(n.pot)} {L("in the pot", "dans la cagnotte")} · {paidCount}/{n.members.length} {L("paid", "ont payé")} · {n.bidCount} {L("bids", "offres")}
          </p>
        </div>
      ) : (
        <div className="flex items-center gap-3">
          {round.beneficiary ? <AppImg src={round.beneficiary.avatar} alt="" width={48} height={48} className="size-12 rounded-full object-cover" /> : null}
          <div>
            <p className="text-lg font-black">
              {round.beneficiaryId === n.me ? L("Your turn to collect", "C'est votre tour") : `${round.beneficiary?.name} ${L("collects", "reçoit")}`}
            </p>
            <p className="text-sm text-white/70">
              {formatXAF(n.pot)} {L("of", "sur")} {formatXAF(n.fullPot)} {L("collected", "collectés")} · {paidCount}/{n.members.length} {L("paid", "ont payé")}
            </p>
          </div>
        </div>
      )}
      <div className="h-2 overflow-hidden rounded-full bg-white/15">
        <div className="h-full rounded-full bg-brand" style={{ width: `${(paidCount / Math.max(1, n.members.length)) * 100}%` }} />
      </div>
      {me && !me.paidThisRound ? (
        <Button className="w-full" onClick={onPay}>
          {L("Pay my share", "Payer ma part")} · {formatXAF(n.myPayment)}
        </Button>
      ) : (
        <p className="text-center text-sm font-semibold text-white/80">{L("You've paid this round. ✓", "Vous avez payé ce tour. ✓")}</p>
      )}

      {n.kind === "bidding" && n.canBid ? (
        <div className="flex gap-2">
          <Input
            inputMode="numeric"
            value={bid}
            onChange={(e) => setBid(e.target.value.replace(/\D/g, ""))}
            placeholder={L(`Your bid, up to ${formatXAF(n.maxBid)}`, `Votre offre, jusqu'à ${formatXAF(n.maxBid)}`)}
            className="bg-white text-ink"
          />
          <Button
            variant="secondary"
            disabled={busy || !bid}
            onClick={() => {
              run({ action: "bid", amount: Number(bid) }, L("Bid placed", "Offre placée"));
              setBid("");
            }}
          >
            {L("Bid", "Enchérir")}
          </Button>
        </div>
      ) : null}
      {n.kind === "bidding" && !n.canBid ? (
        <p className="text-xs text-white/60">{L("You have collected for all your hands; you can't bid again.", "Vous avez reçu pour toutes vos mains ; vous ne pouvez plus enchérir.")}</p>
      ) : null}

      {n.isOwner && (n.kind === "bidding" ? (everyone || overdue) && n.pot > 0 : overdue && (n.kind === "together" || n.pot > 0)) ? (
        <Button variant="secondary" className="w-full" disabled={busy} onClick={() => run({ action: "release" }, L("Round closed", "Tour clôturé"))}>
          {n.kind === "bidding"
            ? L("Close bidding and pay the winner", "Clôturer les enchères et payer le gagnant")
            : n.kind === "together"
              ? L("Close this round and move on", "Clôturer ce tour et continuer")
              : L("Pay out what's collected now", "Verser maintenant ce qui est collecté")}
        </Button>
      ) : null}
    </div>
  );
}

function Fund({ n, onGrant }: { n: NjangiView; onGrant: (to: string, amount: number, note: string) => void }) {
  const L = useL();
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  return (
    <section className="space-y-3 rounded-[1.5rem] bg-white p-4 ring-1 ring-line/80">
      <div className="flex items-baseline justify-between">
        <h2 className="text-sm font-bold uppercase tracking-wide text-muted">{L("Solidarity fund", "Caisse de secours")}</h2>
        <p className="font-mono text-lg font-black">{formatXAF(n.fund)}</p>
      </div>
      <p className="text-xs text-muted">
        {formatXAF(n.solidarity)} {L("per hand per round. What's left is shared when the njangi ends.", "par main et par tour. Le reste est partagé à la fin.")}
      </p>
      {n.isOwner && n.status === "running" && n.fund > 0 ? (
        <div className="space-y-2 rounded-2xl bg-paper p-3">
          <select value={to} onChange={(e) => setTo(e.target.value)} className="h-11 w-full rounded-xl border border-line bg-white px-3 text-sm">
            <option value="">{L("Give to…", "Donner à…")}</option>
            {n.members.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.user?.name || m.userId}
              </option>
            ))}
          </select>
          <div className="flex gap-2">
            <Input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))} placeholder="XAF" className="w-32" />
            <Input value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} placeholder={L("What it's for (everyone sees it)", "Pour quoi (visible de tous)")} />
          </div>
          <Button size="sm" className="w-full" disabled={!to || !amount || note.trim().length < 3} onClick={() => onGrant(to, Number(amount), note.trim())}>
            {L("Give from the fund", "Donner de la caisse")}
          </Button>
        </div>
      ) : null}
      {n.fundLog.length ? (
        <ul className="divide-y divide-line text-sm">
          {n.fundLog.map((f, i) => (
            <li key={i} className="flex justify-between gap-3 py-1.5">
              <span className="min-w-0 truncate">
                <b>{f.user?.name}</b> · {f.note} <span className="text-muted">· {formatDate(f.at)}</span>
              </span>
              <span className="font-mono font-bold">{formatXAF(f.amount)}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

/** The organiser decides on each join request with the person's record and address in view. */
function Requests({ n, run, busy }: { n: NjangiView; run: Run; busy: boolean }) {
  const L = useL();
  return (
    <section className="space-y-3 rounded-[1.5rem] bg-white p-4 ring-2 ring-amber-200">
      <h2 className="text-sm font-bold uppercase tracking-wide text-amber-800">
        {L("Join requests", "Demandes d'entrée")} · {n.requests.length}
      </h2>
      {n.requests.map((q) => (
        <div key={q.userId} className="rounded-2xl bg-paper p-3">
          <div className="flex items-center gap-3">
            {q.user ? <AppImg src={q.user.avatar} alt="" width={40} height={40} className="size-10 rounded-full object-cover" /> : null}
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold">
                {q.user?.name} <span className="font-normal text-muted">@{q.user?.lbpayId}</span>
              </p>
              <p className="text-xs text-muted">
                {q.hands > 1 ? `${q.hands} ${L("hands", "mains")} · ` : ""}
                {q.residence ? `${q.residence.quarter}, ${q.residence.city} · ${q.residence.landmark}` : ""}
                {q.geo ? (
                  <>
                    {" · "}
                    <a href={mapLink(q.geo)} target="_blank" rel="noreferrer" className="font-semibold text-brand-deep underline">
                      {L("see on map", "voir sur la carte")}
                    </a>
                  </>
                ) : (
                  ` · ${L("no location shared", "position non partagée")}`
                )}
              </p>
            </div>
          </div>
          <TrustBadge trust={q.trust} />
          <div className="mt-3 flex gap-2">
            <Button size="sm" variant="secondary" className="flex-1" disabled={busy} onClick={() => run({ action: "decline", to: q.userId }, L("Declined", "Refusé"))}>
              {L("Decline", "Refuser")}
            </Button>
            <Button size="sm" className="flex-1" disabled={busy} onClick={() => run({ action: "accept", to: q.userId }, L("Member accepted", "Membre accepté"))}>
              {L("Accept", "Accepter")}
            </Button>
          </div>
        </div>
      ))}
    </section>
  );
}

function Members({ n }: { n: NjangiView }) {
  const L = useL();
  return (
    <section className="rounded-[1.5rem] bg-white p-4 ring-1 ring-line/80">
      <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-muted">{L("Members", "Membres")}</h2>
      <ul className="divide-y divide-line">
        {n.members.map((m) => (
          <li key={m.userId} className="flex items-center gap-3 py-2">
            {m.user ? <AppImg src={m.user.avatar} alt="" width={36} height={36} className="size-9 rounded-full object-cover" /> : null}
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">
                {m.user?.name || L("Member", "Membre")}{" "}
                {m.userId === n.ownerId ? <span className="text-xs text-muted">· {L("organiser", "organisateur")}</span> : null}
              </p>
              <p className="text-xs text-muted">
                @{m.user?.lbpayId}
                {m.hands > 1 ? ` · ${m.hands} ${L("hands", "mains")}` : ""}
                {n.kind === "together" ? ` · ${L("saved", "épargné")} ${formatXAF(m.saved)}` : ""}
                {n.kind !== "together" && n.status !== "forming" ? ` · ${L("collected", "reçu")} ${m.collected}/${m.hands}` : ""}
                {m.missedRounds ? ` · ${m.missedRounds} ${L("unpaid", "impayé(s)")}` : ""}
              </p>
              {m.residence ? (
                <p className="text-xs text-muted">
                  {m.residence.quarter}, {m.residence.city}
                  {m.residence.landmark ? ` · ${m.residence.landmark}` : ""}
                  {m.geo ? (
                    <>
                      {" · "}
                      <a href={mapLink(m.geo)} target="_blank" rel="noreferrer" className="font-semibold text-brand-deep underline">
                        {L("map", "carte")}
                      </a>
                    </>
                  ) : null}
                </p>
              ) : null}
              <TrustBadge trust={m.trust} compact />
            </div>
            {n.status === "running" ? (
              <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-bold", m.paidThisRound ? "bg-brand-soft text-brand-deep" : "bg-amber-100 text-amber-800")}>
                {m.paidThisRound ? L("Paid", "Payé") : L("Not yet", "Pas encore")}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Schedule({ n }: { n: NjangiView }) {
  const L = useL();
  const together = n.kind === "together";
  return (
    <section className="rounded-[1.5rem] bg-white p-4 ring-1 ring-line/80">
      <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-muted">
        {together ? L("Rounds", "Tours") : n.kind === "bidding" ? L("Rounds and winners", "Tours et gagnants") : L("Turn order", "Ordre des tours")}
      </h2>
      <ol className="space-y-2">
        {n.rounds.map((r) => {
          const who = r.beneficiaryId === n.me ? L("You", "Vous") : r.beneficiary?.name;
          const label = together
            ? r.index === n.rounds.length - 1
              ? L("Collection day", "Jour de collecte")
              : L("Save", "Épargne")
            : n.kind === "bidding" && !r.paidOutAt
              ? L("Decided by bids", "Décidé par enchères")
              : who;
          return (
            <li key={r.index} className="flex items-center justify-between gap-3 text-sm">
              <span className="min-w-0 truncate">
                <b>{r.index + 1}.</b> {label} · {formatDate(r.dueAt)}
              </span>
              <span className={cn("shrink-0 text-xs font-semibold", r.paidOutAt ? "text-brand-deep" : "text-muted")}>
                {r.paidOutAt
                  ? `${together ? L("saved", "épargné") : L("received", "reçu")} ${formatXAF(r.paidOutAmount || 0)}${r.winningBid ? ` · ${L("bid", "offre")} ${formatXAF(r.winningBid)}` : ""}`
                  : r.index === n.currentRound
                    ? L("now", "en cours")
                    : L("upcoming", "à venir")}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
