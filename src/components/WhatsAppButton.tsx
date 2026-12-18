"use client";

import { Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { cx } from "../lib/format";
import { send } from "../lib/track";

/** Logo de WhatsApp (trazo simple, sin marca registrada de más). */
function WhatsAppIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className} fill="currentColor">
      <path d="M12.04 2a9.93 9.93 0 0 0-8.5 15.07L2 22l5.07-1.5A9.94 9.94 0 1 0 12.04 2Zm0 18.1a8.15 8.15 0 0 1-4.15-1.14l-.3-.18-3 .89.9-2.93-.2-.3a8.17 8.17 0 1 1 6.75 3.66Zm4.48-6.12c-.25-.12-1.46-.72-1.68-.8-.23-.08-.39-.12-.56.12-.16.25-.64.8-.78.97-.15.16-.29.18-.53.06a6.7 6.7 0 0 1-3.32-2.9c-.25-.43.25-.4.72-1.33.08-.16.04-.3-.02-.42-.06-.12-.56-1.34-.76-1.84-.2-.48-.4-.41-.56-.42h-.48a.92.92 0 0 0-.66.31 2.78 2.78 0 0 0-.87 2.07 4.83 4.83 0 0 0 1.01 2.56 11.05 11.05 0 0 0 4.23 3.74c1.58.68 2.2.74 2.99.62a2.55 2.55 0 0 0 1.68-1.18 2.08 2.08 0 0 0 .14-1.18c-.06-.1-.22-.16-.47-.29Z" />
    </svg>
  );
}

/**
 * «Escribir por WhatsApp». No pide cuenta. El enlace (con el número del dueño) se pide
 * al servidor al hacer clic, así el número nunca está escrito en la página.
 */
export function WhatsAppButton({
  listingId,
  className,
  size = "lg",
  label = "Escribir por WhatsApp",
}: {
  listingId: string;
  className?: string;
  size?: "md" | "lg";
  label?: string;
}) {
  const [busy, setBusy] = useState(false);

  async function open() {
    if (busy) return;
    setBusy(true);
    // La ventana se abre ya (dentro del clic) para que el navegador no la bloquee.
    const win = window.open("", "_blank");
    try {
      const res = await fetch(`/api/listings/${encodeURIComponent(listingId)}/whatsapp`, { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!res.ok || !data.url) throw new Error(data.error ?? "No pudimos abrir WhatsApp.");
      send("whatsapp_clic", { props: { anuncio: listingId } });
      if (win) win.location.href = data.url;
      else window.location.href = data.url;
    } catch (error) {
      win?.close();
      toast.error(error instanceof Error ? error.message : "No pudimos abrir WhatsApp.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      onClick={open}
      disabled={busy}
      className={cx(
        "inline-flex items-center justify-center gap-2 rounded-ctl bg-exito font-semibold text-crema-050 transition hover:bg-exito/90 disabled:opacity-70",
        size === "lg" ? "h-12 px-5 text-[16px]" : "h-10 px-4 text-[15px]",
        className,
      )}
    >
      {busy ? <Loader2 className="size-5 animate-spin" /> : <WhatsAppIcon className="size-5" />}
      {label}
    </button>
  );
}
