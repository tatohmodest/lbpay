"use client";

import { use, useState } from "react";
import { AppImg } from "@/components/app-img";
import { ConfirmSheet } from "@/components/confirm-sheet";
import { MoneyPage } from "@/components/money-move";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { formatDate, formatXAF } from "@/lib/format";
import { useNjangi, useNjangiAction } from "@/lib/hooks/njangi";
import { useL } from "@/lib/i18n/use-i18n";
import { frequencyWord } from "@/lib/njangi";
import { useNotify } from "@/lib/notify";
import { isPinError, readPinFail } from "@/lib/pin-fail";

export default function NjangiPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const L = useL();
  const notify = useNotify();
  const q = useNjangi(id);
  const act = useNjangiAction(id);
  const [payOpen, setPayOpen] = useState(false);
  const [pinError, setPinError] = useState("");
  const [lockedUntil, setLockedUntil] = useState(0);
  const [copied, setCopied] = useState(false);
  const n = q.data?.njangi;

  if (!n) {
    return (
      <MoneyPage title="Njangi" copy="" backHref="/wallet/njangi" trust={false}>
        <p className="text-sm text-muted">{q.isError ? L("Njangi not found.", "Njangi introuvable.") : L("Loading…", "Chargement…")}</p>
      </MoneyPage>
    );
  }

  const round = n.currentRound !== null ? n.rounds[n.currentRound] : null;
  const together = n.kind === "together";
  const collectionDay = n.rounds.length ? n.rounds[n.rounds.length - 1].dueAt : null;
  const me = n.members.find((m) => m.userId === n.me);
  const paidCount = round ? round.paid.length : 0;
  const overdue = round ? new Date(round.dueAt).getTime() < (q.dataUpdatedAt || 0) : false;
  const invite = L(
    `Join my njangi "${n.name}" on LBPay: ${formatXAF(n.share)} every ${frequencyWord(n.frequency)}. Code: ${n.code}`,
    `Rejoins ma njangi « ${n.name} » sur LBPay : ${formatXAF(n.share)} chaque ${frequencyWord(n.frequency)}. Code : ${n.code}`,
  );

  function run(action: "start" | "leave" | "release", done: string) {
    act.mutate({ action }, { onSuccess: () => notify.success(done, ""), onError: (e) => notify.error(L("Not done", "Échec"), e.message) });
  }

  return (
    <MoneyPage
      title={n.name}
      copy={`${formatXAF(n.share)} ${L("each", "chacun")} · ${L("every", "chaque")} ${frequencyWord(n.frequency)} · ${n.members.length}/${n.maxMembers} ${L("members", "membres")}`}
      backHref="/wallet/njangi"
      trust={false}
    >
      {n.status === "forming" ? (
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
          {n.isOwner ? (
            <Button className="w-full" disabled={n.members.length < 2 || act.isPending} onClick={() => run("start", L("Njangi started", "Njangi lancée"))}>
              {n.order === "draw"
                ? together
                  ? L(`Start saving (${n.members.length} members)`, `Commencer l'épargne (${n.members.length} membres)`)
                  : L(`Start and draw the order (${n.members.length} members)`, `Lancer et tirer l'ordre (${n.members.length} membres)`)
                : L(`Start (${n.members.length} members)`, `Lancer (${n.members.length} membres)`)}
            </Button>
          ) : (
            <p className="text-center text-xs text-muted">{L("The organiser starts the njangi when everyone has joined.", "L'organisateur lance la njangi quand tout le monde a rejoint.")}</p>
          )}
          <Button variant="ghost" className="w-full" onClick={() => run("leave", n.isOwner ? L("Njangi cancelled", "Njangi annulée") : L("You left", "Vous avez quitté"))}>
            {n.isOwner ? L("Cancel this njangi", "Annuler cette njangi") : L("Leave", "Quitter")}
          </Button>
        </div>
      ) : null}

      {round && n.status === "running" ? (
        <div className="space-y-3 rounded-[1.5rem] bg-ink p-5 text-white">
          <p className="text-xs font-bold uppercase tracking-wide text-white/70">
            {L("Round", "Tour")} {round.index + 1} {L("of", "sur")} {n.rounds.length} · {L("due", "échéance")} {formatDate(round.dueAt)}
          </p>
          {together ? (
            <div>
              <p className="text-lg font-black">
                {L("Saving together", "Épargne commune")} · {L("collection day", "jour de collecte")} {collectionDay ? formatDate(collectionDay) : ""}
              </p>
              <p className="text-sm text-white/70">
                {formatXAF(n.pot)} {L("saved by the group", "épargnés par le groupe")} · {L("you", "vous")}: {formatXAF(me?.saved || 0)} · {paidCount}/{n.members.length}{" "}
                {L("paid this round", "ont payé ce tour")}
              </p>
            </div>
          ) : (
          <div className="flex items-center gap-3">
            {round.beneficiary ? (
              <AppImg src={round.beneficiary.avatar} alt="" width={48} height={48} className="size-12 rounded-full object-cover" />
            ) : null}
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
            <Button className="w-full" onClick={() => setPayOpen(true)}>
              {L("Pay my share", "Payer ma part")} · {formatXAF(n.share)}
            </Button>
          ) : (
            <p className="text-center text-sm font-semibold text-white/80">{L("You've paid this round. ✓", "Vous avez payé ce tour. ✓")}</p>
          )}
          {n.isOwner && overdue && n.pot > 0 ? (
            <Button variant="secondary" className="w-full" disabled={act.isPending} onClick={() => run("release", L("Pot paid out", "Cagnotte versée"))}>
              {together ? L("Close this round and move on", "Clôturer ce tour et continuer") : L("Pay out what's collected now", "Verser maintenant ce qui est collecté")}
            </Button>
          ) : null}
        </div>
      ) : null}

      {n.status === "completed" ? (
        <p className="rounded-[1.25rem] bg-brand-soft p-4 text-sm font-semibold text-brand-deep">
          {together
            ? L("Collection day is done: everyone's savings are in their wallets.", "Le jour de collecte est passé : l'épargne de chacun est dans son portefeuille.")
            : L("This njangi is finished: everyone has had their turn.", "Cette njangi est terminée : chacun a eu son tour.")}
        </p>
      ) : null}

      <section className="rounded-[1.5rem] bg-white p-4 ring-1 ring-line/80">
        <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-muted">{L("Members", "Membres")}</h2>
        <ul className="divide-y divide-line">
          {n.members.map((m) => {
            const turn = n.rounds.find((r) => r.beneficiaryId === m.userId);
            return (
              <li key={m.userId} className="flex items-center gap-3 py-2">
                {m.user ? <AppImg src={m.user.avatar} alt="" width={36} height={36} className="size-9 rounded-full object-cover" /> : null}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">
                    {m.user?.name || "Member"} {m.userId === n.ownerId ? <span className="text-xs text-muted">· {L("organiser", "organisateur")}</span> : null}
                  </p>
                  <p className="text-xs text-muted">
                    @{m.user?.lbpayId}
                    {together ? ` · ${L("saved", "épargné")} ${formatXAF(m.saved)}` : turn ? ` · ${L("turn", "tour")} ${turn.index + 1}` : ""}
                    {m.missedRounds ? ` · ${m.missedRounds} ${L("unpaid", "impayé(s)")}` : ""}
                  </p>
                </div>
                {n.status === "running" ? (
                  <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-bold", m.paidThisRound ? "bg-brand-soft text-brand-deep" : "bg-amber-100 text-amber-800")}>
                    {m.paidThisRound ? L("Paid", "Payé") : L("Not yet", "Pas encore")}
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      </section>

      {n.rounds.length ? (
        <section className="rounded-[1.5rem] bg-white p-4 ring-1 ring-line/80">
          <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-muted">{together ? L("Rounds", "Tours") : L("Turn order", "Ordre des tours")}</h2>
          <ol className="space-y-2">
            {n.rounds.map((r) => (
              <li key={r.index} className="flex items-center justify-between gap-3 text-sm">
                <span className="min-w-0 truncate">
                  <b>{r.index + 1}.</b> {together ? (r.index === n.rounds.length - 1 ? L("Collection day", "Jour de collecte") : L("Save", "Épargne")) : r.beneficiaryId === n.me ? L("You", "Vous") : r.beneficiary?.name} · {formatDate(r.dueAt)}
                </span>
                <span className={cn("shrink-0 text-xs font-semibold", r.paidOutAt ? "text-brand-deep" : "text-muted")}>
                  {r.paidOutAt
                    ? `${together ? L("saved", "épargné") : L("received", "reçu")} ${formatXAF(r.paidOutAmount || 0)}`
                    : r.index === n.currentRound
                      ? L("now", "en cours")
                      : L("upcoming", "à venir")}
                </span>
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      <ConfirmSheet
        open={payOpen}
        title={L("Pay your njangi share", "Payer votre part")}
        subtitle={n.name}
        amount={n.share}
        details={[
          { label: L("Round", "Tour"), value: `${(round?.index ?? 0) + 1}` },
          together
            ? { label: L("Collection day", "Jour de collecte"), value: collectionDay ? formatDate(collectionDay) : "" }
            : { label: L("Goes to", "Pour"), value: round?.beneficiaryId === n.me ? L("You", "Vous") : round?.beneficiary?.name || "" },
          { label: L("Fee", "Frais"), value: L("None", "Aucun") },
        ]}
        loading={act.isPending}
        error={pinError}
        lockedUntil={lockedUntil}
        confirmLabel={L("Enter PIN to pay", "Saisissez votre PIN pour payer")}
        onClose={() => setPayOpen(false)}
        onConfirm={(pin) => {
          setPinError("");
          act.mutate(
            { action: "pay", pin },
            {
              onSuccess: (d) => {
                setPayOpen(false);
                notify.success(
                  d.paidOut ? L("Everyone paid: pot sent", "Tout le monde a payé : cagnotte versée") : L("Share paid", "Part payée"),
                  "",
                );
              },
              onError: (err) => {
                const f = readPinFail(err);
                setPinError(f.error);
                setLockedUntil(f.lockedUntil);
                if (!isPinError(f.error)) notify.error(L("Not paid", "Non payé"), f.error);
              },
            },
          );
        }}
      />
    </MoneyPage>
  );
}
