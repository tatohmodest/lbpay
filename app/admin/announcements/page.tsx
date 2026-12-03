"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { AdminHeader, AdminPanel } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/input";
import { formatDate } from "@/lib/format";
import { useNotify } from "@/lib/notify";
import { cn } from "@/lib/cn";

type Tone = "info" | "warning" | "critical";
type Announcement = { id: string; tone: Tone; title: string; message: string; endsAt?: string; createdAt: string };

const TONES: Array<{ id: Tone; label: string; hint: string }> = [
  { id: "info", label: "Info", hint: "News, new features. People can close it." },
  { id: "warning", label: "Warning", hint: "Planned maintenance, slower service. People can close it." },
  { id: "critical", label: "Critical", hint: "Something is down now. Stays on screen until you remove it." },
];

const TEMPLATES: Array<{ label: string; tone: Tone; title: string; message: string; pause?: boolean }> = [
  {
    label: "Withdrawals on hold",
    tone: "critical",
    title: "Withdrawals are on hold for maintenance",
    message: "Your money is safe in your LBPay wallet. Deposits and wallet transfers still work. Withdrawals will resume shortly; we will post here when they do.",
    pause: true,
  },
  {
    label: "Planned maintenance",
    tone: "warning",
    title: "Planned maintenance tonight",
    message: "LBPay will be under maintenance tonight from 23:00 to 01:00. Some payments may be slow during that time. Your money stays safe.",
  },
  {
    label: "Network delays",
    tone: "warning",
    title: "MTN and Orange are slower than usual",
    message: "Mobile Money confirmations are taking longer right now. If a payment shows pending, don't pay twice: it will update by itself.",
  },
  {
    label: "Back to normal",
    tone: "info",
    title: "All services are back to normal",
    message: "Withdrawals and payments are working again. Thank you for your patience.",
  },
];

export default function AdminAnnouncementsPage() {
  const notify = useNotify();
  const client = useQueryClient();
  const [tone, setTone] = useState<Tone>("warning");
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [hours, setHours] = useState("");
  const [pausePayouts, setPausePayouts] = useState(false);
  const [push, setPush] = useState(false);

  const current = useQuery({
    queryKey: ["admin-announcement"],
    queryFn: async () => ((await (await fetch("/api/admin/announcement")).json()) as { announcement: Announcement | null }),
  });

  const send = useMutation({
    mutationFn: async (method: "POST" | "DELETE") => {
      const res = await fetch("/api/admin/announcement", {
        method,
        headers: { "Content-Type": "application/json" },
        body: method === "POST" ? JSON.stringify({ tone, title, message, hours: Number(hours) || 0, pausePayouts, push }) : undefined,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Failed");
      return method;
    },
    onSuccess: (method) => {
      client.invalidateQueries({ queryKey: ["admin-announcement"] });
      client.invalidateQueries({ queryKey: ["announcement"] });
      notify.success(method === "POST" ? "Announcement is live" : "Announcement removed", method === "POST" ? "Everyone sees it at the top of the app." : "");
    },
    onError: (err: Error) => notify.error("Failed", err.message),
  });

  const live = current.data?.announcement;

  return (
    <div className="space-y-4">
      <AdminHeader
        title="Announcements"
        copy="Post a notice every customer sees at the top of the app: maintenance, withdrawals on hold, delays, or news. One is live at a time; a new one replaces it."
      />

      <AdminPanel title="Live now">
        <div className="px-4 pb-4">
          {live ? (
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-bold uppercase text-muted">
                  {live.tone} · since {formatDate(live.createdAt)}
                  {live.endsAt ? ` · until ${formatDate(live.endsAt)}` : " · until removed"}
                </p>
                <p className="mt-1 font-bold">{live.title}</p>
                <p className="text-sm text-muted">{live.message}</p>
              </div>
              <Button size="sm" variant="secondary" disabled={send.isPending} onClick={() => send.mutate("DELETE")}>
                Remove
              </Button>
            </div>
          ) : (
            <p className="text-sm text-muted">No announcement is showing.</p>
          )}
        </div>
      </AdminPanel>

      <AdminPanel title="New announcement" copy="Start from a template or write your own.">
        <div className="space-y-4 px-4 pb-4">
          <div className="flex flex-wrap gap-2">
            {TEMPLATES.map((tpl) => (
              <button
                key={tpl.label}
                type="button"
                className="rounded-full border border-line px-3 py-1.5 text-xs font-semibold hover:bg-brand-soft"
                onClick={() => {
                  setTone(tpl.tone);
                  setTitle(tpl.title);
                  setMessage(tpl.message);
                  setPausePayouts(Boolean(tpl.pause));
                }}
              >
                {tpl.label}
              </button>
            ))}
          </div>

          <div className="grid gap-2 sm:grid-cols-3">
            {TONES.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTone(t.id)}
                className={cn(
                  "rounded-2xl border px-3 py-2 text-left text-sm",
                  tone === t.id ? "border-ink bg-ink text-white" : "border-line bg-white",
                )}
              >
                <span className="font-bold">{t.label}</span>
                <span className={cn("mt-0.5 block text-xs", tone === t.id ? "text-white/80" : "text-muted")}>{t.hint}</span>
              </button>
            ))}
          </div>

          <Field label="Title">
            <Input value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder="Withdrawals are on hold for maintenance" />
          </Field>
          <Field label="Message">
            <Textarea value={message} maxLength={400} rows={3} onChange={(e) => setMessage(e.target.value)} placeholder="What is happening, what still works, and when it will be back." />
          </Field>
          <Field label="Hide automatically after (hours, optional)">
            <Input inputMode="numeric" value={hours} onChange={(e) => setHours(e.target.value.replace(/\D/g, ""))} placeholder="Leave empty to keep it until you remove it" />
          </Field>

          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" className="mt-1" checked={pausePayouts} onChange={(e) => setPausePayouts(e.target.checked)} />
            <span>
              <span className="font-semibold">Also pause all withdrawals now</span>
              <span className="block text-muted">Needs Finance permission. Only an owner can turn withdrawals back on, from Overview.</span>
            </span>
          </label>
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" className="mt-1" checked={push} onChange={(e) => setPush(e.target.checked)} />
            <span>
              <span className="font-semibold">Also send it as a phone notification</span>
              <span className="block text-muted">To everyone with notifications on. Use it for things people must know now.</span>
            </span>
          </label>

          {title || message ? (
            <div>
              <p className="mb-2 text-xs font-bold uppercase text-muted">Preview</p>
              <div
                className={cn(
                  "rounded-[1.25rem] border px-4 py-3 text-sm",
                  tone === "critical" && "border-red-200 bg-red-50 text-red-900",
                  tone === "warning" && "border-amber-200 bg-amber-50 text-amber-900",
                  tone === "info" && "border-line bg-brand-soft text-ink",
                )}
              >
                <p className="font-bold">{title || "Title"}</p>
                <p className="mt-0.5 opacity-90">{message || "Message"}</p>
              </div>
            </div>
          ) : null}

          <Button
            className="w-full sm:w-auto"
            disabled={send.isPending || title.trim().length < 3 || message.trim().length < 3}
            onClick={() => send.mutate("POST")}
          >
            {live ? "Replace the live announcement" : "Publish announcement"}
          </Button>
        </div>
      </AdminPanel>
    </div>
  );
}
