"use client";

import Link from "next/link";
import { useState } from "react";
import { MapPin, ShieldCheck, ShieldAlert } from "lucide-react";
import { Field, Input } from "@/components/ui/input";
import { cn } from "@/lib/cn";
import { useL } from "@/lib/i18n/use-i18n";
import type { NjangiGeo, NjangiResidence, NjangiTrust } from "@/lib/njangi";

export type Place = { residence: NjangiResidence; geo: Omit<NjangiGeo, "at"> | null };

export const emptyPlace = (): Place => ({ residence: { city: "", quarter: "", landmark: "" }, geo: null });

/** Where the member lives, plus an optional one-time phone location only the organiser sees. */
export function AddressFields({ value, onChange }: { value: Place; onChange: (p: Place) => void }) {
  const L = useL();
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState("");
  const set = (k: keyof NjangiResidence, v: string) => onChange({ ...value, residence: { ...value.residence, [k]: v } });
  return (
    <div className="space-y-3 rounded-2xl bg-paper p-3">
      <p className="text-sm font-bold">{L("Where you live", "Où vous habitez")}</p>
      <p className="text-xs leading-5 text-muted">
        {L(
          "Members see your town and quarter. Your landmark and location are only for the organiser and LBPay.",
          "Les membres voient votre ville et votre quartier. Votre repère et votre position sont réservés à l'organisateur et à LBPay.",
        )}
      </p>
      <div className="grid grid-cols-2 gap-2">
        <Field label={L("Town", "Ville")}>
          <Input value={value.residence.city} maxLength={40} onChange={(e) => set("city", e.target.value)} placeholder="Douala" />
        </Field>
        <Field label={L("Quarter", "Quartier")}>
          <Input value={value.residence.quarter} maxLength={60} onChange={(e) => set("quarter", e.target.value)} placeholder="Bonamoussadi" />
        </Field>
      </div>
      <Field label={L("Landmark near your home", "Repère près de chez vous")}>
        <Input
          value={value.residence.landmark}
          maxLength={120}
          onChange={(e) => set("landmark", e.target.value)}
          placeholder={L("Behind the Total station, blue gate", "Derrière la station Total, portail bleu")}
        />
      </Field>
      <button
        type="button"
        disabled={locating}
        onClick={() => {
          if (!navigator.geolocation) return setError(L("This phone can't share its location.", "Ce téléphone ne peut pas partager sa position."));
          setLocating(true);
          setError("");
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              setLocating(false);
              onChange({ ...value, geo: { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy } });
            },
            () => {
              setLocating(false);
              setError(L("Location not shared. You can still continue.", "Position non partagée. Vous pouvez continuer."));
            },
            { enableHighAccuracy: true, timeout: 15_000 },
          );
        }}
        className={cn(
          "flex w-full items-center justify-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold",
          value.geo ? "border-brand bg-brand-soft text-brand-deep" : "border-line bg-white",
        )}
      >
        <MapPin className="size-4" />
        {value.geo
          ? L(`Location added (±${Math.round(value.geo.accuracy)} m)`, `Position ajoutée (±${Math.round(value.geo.accuracy)} m)`)
          : locating
            ? L("Finding you…", "Localisation…")
            : L("Add my current location (optional)", "Ajouter ma position (facultatif)")}
      </button>
      {error ? <p className="text-xs text-amber-700">{error}</p> : null}
    </div>
  );
}

export function placeIsValid(p: Place) {
  const r = p.residence;
  return r.city.trim().length >= 2 && r.quarter.trim().length >= 2 && r.landmark.trim().length >= 3;
}

/** A member's record, at a glance. */
export function TrustBadge({ trust, compact = false }: { trust: NjangiTrust; compact?: boolean }) {
  const L = useL();
  const risky = trust.missedAfterCollecting > 0;
  const Icon = risky ? ShieldAlert : ShieldCheck;
  const record =
    trust.onTime === null
      ? L("New to njangi", "Nouveau en njangi")
      : L(`${Math.round(trust.onTime * 100)}% paid on time (${trust.roundsPaid}/${trust.roundsDue})`, `${Math.round(trust.onTime * 100)} % payé à temps (${trust.roundsPaid}/${trust.roundsDue})`);
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-1.5 text-[11px] font-semibold", compact ? "" : "mt-1")}>
      <span
        className={cn(
          "inline-flex items-center gap-1 rounded-full px-2 py-0.5",
          risky ? "bg-red-100 text-red-700" : trust.proven ? "bg-brand-soft text-brand-deep" : "bg-slate-100 text-slate-700",
        )}
      >
        <Icon className="size-3" />
        {risky ? L("Missed after collecting", "Impayé après avoir reçu") : trust.proven ? L("Proven payer", "Payeur fiable") : L("Building record", "Historique en cours")}
      </span>
      {!compact ? (
        <>
          {trust.kycVerified ? <span className="rounded-full bg-sky-100 px-2 py-0.5 text-sky-800">{L("ID verified", "Identité vérifiée")}</span> : null}
          <span className="text-muted">{record}</span>
          <span className="text-muted">· {L(`${trust.accountDays} days on LBPay`, `${trust.accountDays} jours sur LBPay`)}</span>
          {trust.completed ? <span className="text-muted">· {L(`${trust.completed} njangi finished`, `${trust.completed} njangi terminée(s)`)}</span> : null}
        </>
      ) : null}
    </span>
  );
}

/** Shown instead of the njangi forms until the person's identity is verified. */
export function VerifyFirst() {
  const L = useL();
  return (
    <div className="rounded-[1.25rem] border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
      <p className="font-bold">{L("Verify your identity to use Njangi", "Vérifiez votre identité pour utiliser Njangi")}</p>
      <p className="mt-1">
        {L(
          "Everyone in a njangi trusts each other with real money, so every member must have a verified ID.",
          "Dans une njangi, chacun confie de l'argent aux autres : chaque membre doit avoir une identité vérifiée.",
        )}
      </p>
      <Link href="/wallet/kyc" className="mt-3 inline-flex rounded-full bg-amber-900 px-4 py-2 text-xs font-bold text-white">
        {L("Verify my identity", "Vérifier mon identité")}
      </Link>
    </div>
  );
}

export function mapLink(geo: { lat: number; lng: number }) {
  return `https://www.google.com/maps?q=${geo.lat},${geo.lng}`;
}
