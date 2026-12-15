import { BadgeCheck, Gavel, HandCoins, HeartHandshake, MapPin, PiggyBank, RefreshCw, ShieldCheck, Users, Wallet } from "lucide-react";
import { Container } from "@/components/marketing/container";
import { FaqAccordion } from "@/components/marketing/faq-accordion";
import { productMetadata } from "@/components/marketing/product-page";
import { Accent, ButtonLink, CheckList, CtaBand, Eyebrow, Feature, Lead, PageHero, SectionTitle } from "@/components/marketing/ui";

export const metadata = productMetadata(
  "Njangi on LBPay: save together, take turns, collect safely",
  "Run your njangi (tontine) on LBPay: take turns, bidding or save together, with hands, a solidarity fund and cash-out cover. Every member ID-verified, every franc on record.",
  "/njangi",
);

const kinds = [
  {
    icon: RefreshCw,
    title: "Take turns",
    tag: "The classic njangi",
    copy: "Everyone pays the same share each round and one member takes the whole pot, until everyone has had a turn. The order is set by a fair draw, by join order, or by the organiser.",
  },
  {
    icon: Gavel,
    title: "Bidding",
    tag: "Tontine à enchères",
    copy: "Need the money early? Each round, members who haven't collected yet bid. The highest bid takes the pot minus the bid, and the bid is shared among everyone else. No bids: a fair draw.",
  },
  {
    icon: PiggyBank,
    title: "Save together",
    tag: "Tontine d'épargne",
    copy: "Everyone saves every round, and on collection day each member gets their own savings back, all on the same day. Perfect for Christmas, school fees or the rentrée.",
  },
];

const options = [
  { icon: Users, title: "Hands", copy: "Hold one, two or three places. Pay and collect that many times, just like at the meeting." },
  { icon: HeartHandshake, title: "Solidarity fund", copy: "A small extra each round for members' emergencies: caisse de secours. Every gift is on record; what's left is shared at the end." },
  { icon: Wallet, title: "Cash-out cover", copy: "Each member adds 2.5% so whoever collects can send the whole pot to MTN or Orange and still receive the full amount." },
  { icon: HandCoins, title: "Free between wallets", copy: "Paying your share from your LBPay wallet costs nothing. You confirm every payment with your PIN." },
];

const trust = [
  { icon: BadgeCheck, title: "Every member ID-verified", copy: "Nobody joins a njangi without an approved identity check." },
  { icon: Users, title: "The organiser approves who joins", copy: "Each request shows the person's payment record and where they live, before they're in." },
  { icon: MapPin, title: "Address on file", copy: "Town, quarter and a landmark for everyone. Phone location is optional and only the organiser sees it." },
  { icon: ShieldCheck, title: "Proven payers collect first", copy: "Early turns go to members with a clean record, so nobody can collect early and disappear." },
];

const steps = [
  { t: "Start or join", d: "Pick the kind, the share, how often and how many members. Invite with a 6-letter code or on WhatsApp." },
  { t: "Accept your members", d: "See each request's ID check, payment record and address, then accept or decline." },
  { t: "Pay your share", d: "Each round, pay from your wallet with your PIN. Everyone sees who has paid." },
  { t: "Collect", d: "When everyone has paid, LBPay pays the round's member at once, or everyone on collection day." },
];

const faqs = [
  {
    question: "Is my njangi money safe with LBPay?",
    answer:
      "Each round's money is held by LBPay until it is paid out by your group's rules, and every share, payout and fund gift is recorded for every member to see. Members confirm every payment with their PIN, every member is ID-verified, and early turns go to proven payers.",
  },
  {
    question: "What does it cost?",
    answer:
      "Paying your share from your LBPay wallet is free, and receiving the pot is free. You only pay LBPay's normal fees to add money from MTN or Orange or to send money out to them. With cash-out cover on, the group pays that last fee so whoever collects gets the full amount.",
  },
  {
    question: "What if a member doesn't pay?",
    answer:
      "Everyone sees who has paid each round. After the due date the organiser can pay out what was collected so the group isn't held up, and the unpaid round stays on that member's record. Members who stop paying after collecting are flagged to every future group.",
  },
  {
    question: "Can I run a bidding njangi or keep a caisse de secours?",
    answer:
      "Yes. Choose Bidding when you start the njangi, and turn on the solidarity fund to set a small extra per round. The organiser gives from the fund with a reason every member can see.",
  },
  {
    question: "Do I need an LBPay account?",
    answer: "Yes, with a verified identity. Opening an account is free and takes about two minutes; identity checks are reviewed by the LBPay team.",
  },
];

export default function NjangiPage() {
  return (
    <div className="bg-paper">
      <PageHero
        eyebrow="Njangi · tontine"
        title={
          <>
            Your njangi, <Accent className="text-brand">without the chasing.</Accent>
          </>
        }
        lead="Run your njangi on LBPay the way your group already does: take turns, bid for the pot, or all collect on one day. Every member verified, every franc on record."
        actions={
          <>
            <ButtonLink href="/signup" arrow>
              Start a njangi
            </ButtonLink>
            <ButtonLink href="#video" variant="ghost-dark">
              Watch how it works
            </ButtonLink>
          </>
        }
        aside={
          <div className="relative">
            <div className="absolute -inset-8 rounded-full bg-brand/20 blur-3xl" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/illustrations/actions/people.webp" alt="" className="relative mx-auto w-64 md:w-80" />
          </div>
        }
      />

      <section id="video" className="scroll-mt-24 py-16 lg:py-24">
        <Container>
          <div className="mx-auto max-w-2xl text-center">
            <Eyebrow>See it in under two minutes</Eyebrow>
            <SectionTitle className="mt-4">
              Njangi on LBPay, <Accent>from start to collection day.</Accent>
            </SectionTitle>
          </div>
          <div className="mx-auto mt-10 max-w-4xl overflow-hidden rounded-[1.75rem] bg-forest shadow-[0_30px_80px_rgba(6,38,28,0.25)] ring-1 ring-line">
            <video
              className="aspect-video w-full"
              controls
              playsInline
              preload="metadata"
              poster="/videos/lbpay-njangi-poster.jpg"
            >
              <source src="/videos/lbpay-njangi.mp4" type="video/mp4" />
            </video>
          </div>
        </Container>
      </section>

      <section className="bg-white py-20 lg:py-28">
        <Container>
          <div className="max-w-2xl">
            <Eyebrow>Three kinds of njangi</Eyebrow>
            <SectionTitle className="mt-4">
              Every way Cameroon <Accent>runs njangi.</Accent>
            </SectionTitle>
            <Lead className="mt-5">Choose when you start. LBPay handles the money and the record; your group keeps its rules.</Lead>
          </div>
          <div className="mt-12 grid gap-5 lg:grid-cols-3">
            {kinds.map((k) => (
              <div key={k.title} className="rounded-[1.75rem] bg-paper p-7 ring-1 ring-line">
                <k.icon className="h-8 w-8 text-brand-deep" />
                <p className="mt-5 text-[12px] font-semibold uppercase tracking-[0.14em] text-muted">{k.tag}</p>
                <h3 className="mt-1 text-2xl font-bold tracking-tight text-ink">{k.title}</h3>
                <p className="mt-3 text-[15px] leading-7 text-muted">{k.copy}</p>
              </div>
            ))}
          </div>
        </Container>
      </section>

      <section className="py-20 lg:py-28">
        <Container>
          <div className="max-w-2xl">
            <Eyebrow>Your group, your rules</Eyebrow>
            <SectionTitle className="mt-4">
              The options your meeting <Accent>already uses.</Accent>
            </SectionTitle>
          </div>
          <div className="mt-14 grid gap-x-10 gap-y-12 sm:grid-cols-2">
            {options.map((o) => (
              <Feature key={o.title} icon={o.icon} title={o.title}>
                {o.copy}
              </Feature>
            ))}
          </div>
          <div className="mt-14 overflow-hidden rounded-[1.75rem] bg-forest p-8 text-white md:p-12">
            <p className="text-[13px] font-semibold uppercase tracking-[0.16em] text-hero-muted">Cash-out cover, in numbers</p>
            <div className="mt-5 grid gap-4 md:grid-cols-3">
              {[
                { k: "Share", v: "50,000" },
                { k: "+ cover (2.5%)", v: "1,250" },
                { k: "Each member pays", v: "51,250" },
              ].map((x) => (
                <div key={x.k} className="rounded-2xl bg-white/[0.07] p-5 ring-1 ring-white/10">
                  <p className="text-sm text-hero-muted">{x.k}</p>
                  <p className="tabular mt-1 text-3xl font-bold">{x.v} XAF</p>
                </div>
              ))}
            </div>
            <p className="mt-5 text-[15px] leading-7 text-hero-muted">
              With 10 members, whoever collects gets 512,500 XAF and can send 500,000 XAF to MTN or Orange in full: the
              12,500 XAF fee is already covered.
            </p>
          </div>
        </Container>
      </section>

      <section className="bg-white py-20 lg:py-28">
        <Container className="grid items-start gap-14 lg:grid-cols-2 lg:gap-20">
          <div>
            <Eyebrow>Built on trust</Eyebrow>
            <SectionTitle className="mt-4">
              Know who you&apos;re saving <Accent>with.</Accent>
            </SectionTitle>
            <Lead className="mt-5">
              A njangi works because members trust each other. LBPay makes that trust visible: who they are, where they
              live, and how they&apos;ve paid before.
            </Lead>
            <CheckList
              className="mt-8"
              items={[
                "Every share and payout on record, for every member",
                "Push alerts when a round opens and when the pot lands",
                "Members who stop paying after collecting are flagged",
              ]}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {trust.map((x) => (
              <div key={x.title} className="rounded-[1.5rem] bg-paper p-6 ring-1 ring-line">
                <x.icon className="h-6 w-6 text-brand-deep" />
                <h3 className="mt-4 font-bold text-ink">{x.title}</h3>
                <p className="mt-2 text-[14px] leading-6 text-muted">{x.copy}</p>
              </div>
            ))}
          </div>
        </Container>
      </section>

      <section className="py-20 lg:py-28">
        <Container>
          <div className="max-w-2xl">
            <Eyebrow>How it works</Eyebrow>
            <SectionTitle className="mt-4">
              Four steps. <Accent>No notebook.</Accent>
            </SectionTitle>
          </div>
          <ol className="mt-12 grid gap-6 md:grid-cols-2 lg:grid-cols-4">
            {steps.map((s, i) => (
              <li key={s.t} className="rounded-[1.5rem] bg-white p-6 ring-1 ring-line">
                <span className="grid h-9 w-9 place-items-center rounded-full bg-ink text-[14px] font-bold text-white">{i + 1}</span>
                <p className="mt-4 font-semibold text-ink">{s.t}</p>
                <p className="mt-2 text-[14px] leading-6 text-muted">{s.d}</p>
              </li>
            ))}
          </ol>
        </Container>
      </section>

      <section className="bg-white py-20 lg:py-28">
        <Container className="grid gap-12 lg:grid-cols-[0.8fr_1.2fr]">
          <div>
            <Eyebrow>Questions</Eyebrow>
            <SectionTitle className="mt-4">
              Njangi on LBPay, <Accent>answered.</Accent>
            </SectionTitle>
          </div>
          <FaqAccordion items={faqs} />
        </Container>
      </section>

      <div className="pt-16">
        <CtaBand
          title={
            <>
              Bring your njangi <Accent className="text-brand">to LBPay.</Accent>
            </>
          }
          copy="Free to open. Free between wallets. Every member verified, every franc on record."
          primary={{ href: "/signup", label: "Start a njangi" }}
          secondary={{ href: "/products/wallet", label: "About the wallet" }}
        />
      </div>
    </div>
  );
}
