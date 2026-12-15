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
import { useMe } from "@/lib/hooks/wallet";
import { AddressFields, VerifyFirst, emptyPlace, placeIsValid } from "@/components/njangi-trust";

const FREQS: Array<{ id: NjangiFrequency; en: string; fr: string }> = [
  { id: "weekly", en: "Weekly", fr: "Chaque semaine" },
  { id: "biweekly", en: "Every 2 weeks", fr: "Toutes les 2 semaines" },
  { id: "monthly", en: "Monthly", fr: "Chaque mois" },
];

function kindLabel(kind: NjangiKind, L: (en: string, fr: string) => string) {
  return kind === "together" ? L("Save together", "Épargne commune") : kind === "bidding" ? L("Bidding", "Enchères") : L("Take turns", "Chacun son tour");
}

function Choice<T extends string>({
  value,
  onChange,
  options,
  cols = 2,
}: {
  value: T;
  onChange: (v: T) => void;
  options: Array<{ id: T; title: string; hint?: string }>;
  cols?: 2 | 3;
}) {
  return (
    <div className={cn("grid gap-2", cols === 3 ? "grid-cols-3" : "grid-cols-2")}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          onClick={() => onChange(o.id)}
          className={cn("rounded-2xl border px-3 py-2 text-left", value === o.id ? "border-ink bg-ink text-white" : "border-line")}
        >
          <span className="block text-sm font-bold">{o.title}</span>
          {o.hint ? <span className={cn("block text-[11px] leading-4", value === o.id ? "text-white/80" : "text-muted")}>{o.hint}</span> : null}
        </button>
      ))}
    </div>
  );
}

function HandsPicker({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const L = useL();
  return (
    <div className="flex items-center gap-2">
      <span className="text-sm font-semibold">{L("Hands", "Mains")}</span>
      {[1, 2, 3].map((h) => (
        <button
          key={h}
          type="button"
          onClick={() => onChange(h)}
          className={cn("h-9 w-9 rounded-full border text-sm font-bold", value === h ? "border-ink bg-ink text-white" : "border-line")}
        >
          {h}
        </button>
      ))}
      <span className="text-[11px] leading-4 text-muted">{L("More hands: pay and collect more times", "Plus de mains : payer et recevoir plus de fois")}</span>
    </div>
  );
}

export default function NjangiHomePage() {
  const L = useL();
  const list = useNjangis();
  const me = useMe();
  const [creating, setCreating] = useState(false);
  const groups = list.data?.njangis || [];
  const verified = (me.data?.user?.kyc as { personal?: string } | undefined)?.personal === "verified";

  return (
    <MoneyPage
      title="Njangi"
      copy={L(
        "Save together the way your group already does: take turns, bid for the pot, or all collect on one day.",
        "Épargnez ensemble comme votre groupe le fait déjà : chacun son tour, enchères pour la cagnotte, ou tous le même jour.",
      )}
    >
      <div className="grid grid-cols-3 gap-2 text-center">
        {[
          { art: ACTION_ART.people, t: L("Gather your group", "Réunissez votre groupe") },
          { art: ACTION_ART.send, t: L("Pay your share from your wallet", "Payez votre part depuis le portefeuille") },
          { art: ACTION_ART.receive, t: L("Collect by your group's rules", "Recevez selon vos règles") },
        ].map((s) => (
          <div key={s.t} className="rounded-[1.25rem] bg-white p-3 ring-1 ring-line/80">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={s.art} alt="" className="mx-auto h-14 w-14 object-contain" />
            <p className="mt-1 text-xs font-semibold leading-4">{s.t}</p>
          </div>
        ))}
      </div>

      {me.isFetched && !verified ? (
        <VerifyFirst />
      ) : (
        <>
          <JoinCard />
          {creating ? (
            <CreateCard onCancel={() => setCreating(false)} />
          ) : (
            <Button className="w-full" onClick={() => setCreating(true)}>
              {L("Start a njangi", "Lancer une njangi")}
            </Button>
          )}
        </>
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
  const paidMine = n.members.find((m) => m.userId === n.me)?.paidThisRound;
  return (
    <Link href={`/wallet/njangi/${n.id}`} className="block rounded-[1.25rem] bg-white p-4 ring-1 ring-line/80 transition hover:ring-brand/40">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-bold">{n.name}</p>
          <p className="text-xs text-muted">
            {kindLabel(n.kind, L)} · {formatXAF(n.myPayment)} {L("every", "chaque")} {frequencyWord(n.frequency)} · {n.members.length}/{n.maxMembers}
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
          {n.pending
            ? L("Waiting for approval", "En attente d'accord")
            : n.status === "running"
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
      {round ? (
        <p className="mt-2 text-xs text-muted">
          {L("Round", "Tour")} {round.index + 1}/{n.rounds.length} · {L("due", "échéance")} {formatDate(round.dueAt)}
          {n.kind === "rotating" ? ` · ${round.beneficiaryId === n.me ? L("your turn", "votre tour") : round.beneficiary?.name}` : ""}
          {n.kind === "bidding" ? ` · ${n.topBid ? `${L("top bid", "meilleure offre")} ${formatXAF(n.topBid.amount)}` : L("no bid yet", "pas encore d'offre")}` : ""}
          {n.kind === "together" ? ` · ${L("collection day", "jour de collecte")} ${formatDate(n.rounds[n.rounds.length - 1].dueAt)}` : ""}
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
  const [hands, setHands] = useState(1);
  const [place, setPlace] = useState(emptyPlace);
  return (
    <div className="space-y-3 rounded-[1.25rem] bg-white p-3 ring-1 ring-line/80">
      <div className="flex gap-2">
        <Input
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6))}
          placeholder={L("Join with a code, e.g. K7P2QD", "Rejoindre avec un code, ex. K7P2QD")}
          className="font-mono tracking-widest"
        />
        <Button
          disabled={code.length !== 6 || join.isPending || !placeIsValid(place)}
          onClick={() =>
            join.mutate(
              { code, hands, residence: place.residence, geo: place.geo },
              {
                onSuccess: (d) => router.push(`/wallet/njangi/${d.njangi.id}`),
                onError: (e) => notify.error(L("Couldn't join", "Impossible de rejoindre"), e.message),
              },
            )
          }
        >
          {L("Join", "Rejoindre")}
        </Button>
      </div>
      {code.length === 6 ? (
        <>
          <HandsPicker value={hands} onChange={setHands} />
          <AddressFields value={place} onChange={setPlace} />
        </>
      ) : null}
    </div>
  );
}

function CreateCard({ onCancel }: { onCancel: () => void }) {
  const L = useL();
  const router = useRouter();
  const notify = useNotify();
  const create = useCreateNjangi();
  const [kind, setKind] = useState<NjangiKind>("rotating");
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("10000");
  const [members, setMembers] = useState("10");
  const [frequency, setFrequency] = useState<NjangiFrequency>("monthly");
  const [order, setOrder] = useState<NjangiOrder>("draw");
  const [rounds, setRounds] = useState("12");
  const [cover, setCover] = useState(true);
  const [fundOn, setFundOn] = useState(false);
  const [solidarity, setSolidarity] = useState("500");
  const [hands, setHands] = useState(1);
  const [approveJoins, setApproveJoins] = useState(true);
  const [protectEarly, setProtectEarly] = useState(true);
  const [place, setPlace] = useState(emptyPlace);

  const a = Math.max(0, Number(amount) || 0);
  const m = Math.max(0, Number(members) || 0);
  const rCount = Math.max(0, Number(rounds) || 0);
  const extra = cover ? cashOutCover(a) : 0;
  const fund = fundOn ? Math.max(0, Number(solidarity) || 0) : 0;
  const maxFund = Math.floor(a * NJANGI.maxSolidarityShare);
  const perHand = a + extra + fund;

  return (
    <div className="space-y-4 rounded-[1.5rem] bg-white p-5 ring-1 ring-line/80">
      <p className="text-sm font-bold">{L("What kind of njangi?", "Quel type de njangi ?")}</p>
      <Choice<NjangiKind>
        value={kind}
        onChange={setKind}
        cols={3}
        options={[
          { id: "rotating", title: L("Take turns", "Chacun son tour"), hint: L("One member takes the whole pot each round", "Un membre prend toute la cagnotte à chaque tour") },
          { id: "bidding", title: L("Bidding", "Enchères"), hint: L("Bid to collect early; the bid is shared", "Enchérir pour recevoir tôt ; l'offre est partagée") },
          { id: "together", title: L("Save together", "Épargne commune"), hint: L("Everyone collects on the same day", "Tous reçoivent le même jour") },
        ]}
      />
      <Field label={L("Name", "Nom")}>
        <Input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder={L("Family njangi", "Njangi de la famille")} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={L("Share per hand (XAF)", "Part par main (XAF)")}>
          <Input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))} />
        </Field>
        <Field label={L("Members", "Membres")}>
          <Input inputMode="numeric" value={members} onChange={(e) => setMembers(e.target.value.replace(/\D/g, ""))} />
        </Field>
      </div>
      <Choice<NjangiFrequency> value={frequency} onChange={setFrequency} cols={3} options={FREQS.map((f) => ({ id: f.id, title: L(f.en, f.fr) }))} />

      {kind === "together" ? (
        <Field label={L("How many rounds before collection day", "Nombre de tours avant le jour de collecte")}>
          <Input inputMode="numeric" value={rounds} onChange={(e) => setRounds(e.target.value.replace(/\D/g, ""))} />
        </Field>
      ) : null}
      {kind === "rotating" ? (
        <Choice<NjangiOrder>
          value={order}
          onChange={setOrder}
          cols={3}
          options={[
            { id: "draw", title: L("Fair draw", "Tirage"), hint: L("Drawn when you start", "Tiré au démarrage") },
            { id: "join", title: L("Join order", "Ordre d'arrivée"), hint: L("First in, first paid", "Premier inscrit, premier servi") },
            { id: "manual", title: L("I set it", "Je le fixe"), hint: L("You arrange the turns", "Vous ordonnez les tours") },
          ]}
        />
      ) : null}
      {kind === "bidding" ? (
        <p className="rounded-2xl bg-paper p-3 text-xs leading-5 text-muted">
          {L(
            "Each round, members who haven't collected yet bid. The highest bid takes the pot minus the bid, and the bid is shared among everyone else. No bids: a fair draw. Bids are capped at 30% of the pot.",
            "À chaque tour, les membres qui n'ont pas encore reçu font une offre. La meilleure offre prend la cagnotte moins l'offre, partagée entre les autres. Sans offre : tirage au sort. Offre maximale : 30 % de la cagnotte.",
          )}
        </p>
      ) : null}

      <HandsPicker value={hands} onChange={setHands} />

      <label className="flex items-start gap-3 rounded-2xl bg-brand-soft p-3 text-sm">
        <input type="checkbox" className="mt-1" checked={cover} onChange={(e) => setCover(e.target.checked)} />
        <span>
          <span className="font-bold">{L("Cover the cash-out", "Couvrir le retrait")}</span>
          <span className="block text-muted">
            {L(
              `Each hand adds ${formatXAF(cashOutCover(a))}, so whoever collects can send it all to MTN or Orange and still get the full amount.`,
              `Chaque main ajoute ${formatXAF(cashOutCover(a))}, pour que celui qui reçoit envoie tout vers MTN ou Orange et touche le montant complet.`,
            )}
          </span>
        </span>
      </label>
      <label className="flex items-start gap-3 rounded-2xl bg-paper p-3 text-sm">
        <input type="checkbox" className="mt-1" checked={fundOn} onChange={(e) => setFundOn(e.target.checked)} />
        <span className="flex-1">
          <span className="font-bold">{L("Solidarity fund (caisse de secours)", "Caisse de secours")}</span>
          <span className="block text-muted">
            {L(
              "A small extra each round for members' emergencies. You give from it with a reason everyone sees; what's left is shared at the end.",
              "Un petit supplément à chaque tour pour les urgences des membres. Vous donnez avec une raison visible de tous ; le reste est partagé à la fin.",
            )}
          </span>
          {fundOn ? (
            <span className="mt-2 flex items-center gap-2">
              <Input inputMode="numeric" value={solidarity} onChange={(e) => setSolidarity(e.target.value.replace(/\D/g, ""))} className="w-32" />
              <span className="text-xs text-muted">
                XAF {L("per hand per round, up to", "par main et par tour, jusqu'à")} {formatXAF(maxFund)}
              </span>
            </span>
          ) : null}
        </span>
      </label>

      <div className="space-y-2 rounded-2xl border border-line p-3 text-sm">
        <p className="font-bold">{L("Trust and safety", "Confiance et sécurité")}</p>
        <label className="flex items-start gap-3">
          <input type="checkbox" className="mt-1" checked={approveJoins} onChange={(e) => setApproveJoins(e.target.checked)} />
          <span>
            <span className="font-semibold">{L("I approve who joins", "J'approuve qui rejoint")}</span>
            <span className="block text-xs text-muted">{L("See each person's ID check, payment record and address before they're in.", "Voyez la vérification, l'historique et l'adresse avant d'accepter.")}</span>
          </span>
        </label>
        {kind !== "together" ? (
          <label className="flex items-start gap-3">
            <input type="checkbox" className="mt-1" checked={protectEarly} onChange={(e) => setProtectEarly(e.target.checked)} />
            <span>
              <span className="font-semibold">{L("Protect early turns", "Protéger les premiers tours")}</span>
              <span className="block text-xs text-muted">
                {L(
                  "Members with a proven payment record collect first, so nobody can collect early and stop paying.",
                  "Les membres au bon historique reçoivent en premier, pour que personne ne reçoive tôt puis cesse de payer.",
                )}
              </span>
            </span>
          </label>
        ) : null}
        <p className="text-xs text-muted">{L("Every member needs a verified ID.", "Chaque membre doit avoir une identité vérifiée.")}</p>
      </div>
      <AddressFields value={place} onChange={setPlace} />

      <div className="rounded-2xl bg-paper p-3 text-sm">
        <p>
          {L("Each hand pays", "Chaque main paie")} <b>{formatXAF(perHand)}</b> {L("every", "chaque")} {frequencyWord(frequency)}
          {hands > 1 ? (
            <>
              {" "}
              · {L("you pay", "vous payez")} <b>{formatXAF(perHand * hands)}</b>
            </>
          ) : null}
          .
        </p>
        <p>
          {kind === "together"
            ? `${L("On collection day each hand gets", "Le jour de collecte, chaque main reçoit")} ${formatXAF((a + extra) * rCount)}.`
            : `${L("Full pot each round", "Cagnotte complète à chaque tour")}: ${formatXAF((a + extra) * m)}${L(" with one hand each", " avec une main chacun")}.`}{" "}
          {L("Paying between LBPay wallets is free.", "Payer entre portefeuilles LBPay est gratuit.")}
        </p>
      </div>
      <div className="flex gap-2">
        <Button variant="secondary" onClick={onCancel}>
          {L("Cancel", "Annuler")}
        </Button>
        <Button
          className="flex-1"
          disabled={
            create.isPending ||
            name.trim().length < 2 ||
            a < NJANGI.minAmount ||
            m < NJANGI.minMembers ||
            (kind === "together" && rCount < 1) ||
            fund > maxFund ||
            !placeIsValid(place)
          }
          onClick={() =>
            create.mutate(
              {
                kind,
                rounds: kind === "together" ? rCount : undefined,
                name,
                amount: a,
                frequency,
                maxMembers: m,
                order,
                coverCashOut: cover,
                solidarity: fund,
                hands,
                approveJoins,
                protectEarly,
                residence: place.residence,
                geo: place.geo,
              },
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
