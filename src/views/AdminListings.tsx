"use client";

import { ArrowLeft, Search } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Badge, Button, ButtonLink, Container, Modal } from "../components/ui";
import { fieldClass } from "../components/WaitlistForm";
import { cx, money } from "../lib/format";
import { Link } from "../lib/router";
import { useStore } from "../lib/store";
import { NotFound } from "./NotFound";

type Row = {
  id: string;
  title: string;
  type: string;
  zone: string;
  region: string;
  price_month: string | null;
  prices: Record<string, number> | null;
  created_at: string;
  published_at: string | null;
  status: "pendiente" | "publicada" | "rechazada" | "pausada";
  deleted_at: string | null;
  owner_email: string | null;
  contact_name: string;
  wa_clicks: number;
};
type LogRow = { admin_email: string; listing_id: string; listing_title: string | null; action: string; at: string };
type Action = "despublicar" | "borrar" | "restaurar" | "purgar";
type Filter = "todos" | "publicados" | "despublicados" | "revision" | "borrados";

const FILTERS: [Filter, string][] = [
  ["todos", "Todos"],
  ["publicados", "Publicados"],
  ["despublicados", "Despublicados"],
  ["revision", "En revisión"],
  ["borrados", "Borrados"],
];

const ACTION_TEXT: Record<Action, { verb: string; title: string; body: string; tone: "ink" | "primary" }> = {
  despublicar: {
    verb: "Despublicar",
    title: "¿Despublicar?",
    body: "Deja de verse en el sitio, pero no se borra. Su dueño no lo puede volver a publicar solo; tú sí, con «Restaurar».",
    tone: "ink",
  },
  borrar: {
    verb: "Borrar",
    title: "¿Borrar?",
    body: "Desaparece del sitio, de Explorar, de las búsquedas y del sitemap, y su enlace da error 404. Se puede restaurar desde aquí.",
    tone: "ink",
  },
  restaurar: {
    verb: "Restaurar",
    title: "¿Restaurar?",
    body: "Un anuncio borrado vuelve a como estaba antes de borrarlo. Uno despublicado vuelve a publicarse.",
    tone: "primary",
  },
  purgar: {
    verb: "Borrar definitivamente",
    title: "¿Borrar definitivamente?",
    body: "Se elimina el anuncio, sus fotos y sus conversaciones. No se puede deshacer.",
    tone: "ink",
  },
};

const ACTION_LOG: Record<string, string> = {
  despublicar: "despublicó",
  borrar: "borró",
  restaurar: "restauró",
  purgar: "borró definitivamente",
};

const date = (v: string) =>
  new Intl.DateTimeFormat("es", { day: "numeric", month: "short", year: "numeric", timeZone: "America/El_Salvador" }).format(new Date(v));

function stateOf(r: Row): { label: string; tone: "exito" | "aviso" | "error" | "neutral" } {
  if (r.deleted_at) return { label: "Borrado", tone: "error" };
  if (r.status === "publicada") return { label: "Publicado", tone: "exito" };
  if (r.status === "pendiente") return { label: "En revisión", tone: "aviso" };
  if (r.status === "pausada") return { label: "Pausado por el dueño", tone: "neutral" };
  return { label: "Despublicado", tone: "neutral" };
}

function priceOf(r: Row) {
  const m = r.price_month ? Number(r.price_month) : null;
  if (m) return `${money(m)}/mes`;
  const [k, v] = Object.entries(r.prices ?? {})[0] ?? [];
  return v ? `${money(v)} (${k})` : "—";
}

/** Acciones que aplican a un anuncio según su estado. */
function actionsFor(r: Row): Action[] {
  if (r.deleted_at) return ["restaurar", "purgar"];
  const list: Action[] = [];
  if (r.status !== "rechazada") list.push("despublicar");
  if (r.status !== "publicada") list.push("restaurar");
  list.push("borrar");
  return list;
}

/**
 * /admin/anuncios: todos los anuncios con búsqueda, filtro por estado, acciones por
 * anuncio y en grupo. Solo para admins; la API rechaza a cualquier otra persona.
 */
export function AdminListings() {
  const { user, authLoaded } = useStore();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [log, setLog] = useState<LogRow[]>([]);
  const [q, setQ] = useState("");
  const [estado, setEstado] = useState<Filter>("todos");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pending, setPending] = useState<{ action: Action; ids: string[] } | null>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const params = new URLSearchParams({ q, estado });
    const res = await fetch(`/api/admin/anuncios?${params}`);
    if (!res.ok) return toast.error("No se pudo cargar la lista.");
    const data = (await res.json()) as { listings: Row[]; log: LogRow[] };
    setRows(data.listings);
    setLog(data.log);
    setSelected((s) => new Set([...s].filter((id) => data.listings.some((l) => l.id === id))));
  }, [q, estado]);

  useEffect(() => {
    if (!user?.admin) return;
    const t = window.setTimeout(load, q ? 300 : 0);
    return () => window.clearTimeout(t);
  }, [user, load, q]);

  async function run() {
    if (!pending) return;
    setBusy(true);
    const res = await fetch("/api/admin/anuncios", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: pending.ids, accion: pending.action, confirmacion: typed }),
    });
    const data = (await res.json().catch(() => ({}))) as { changed?: number; error?: string };
    setBusy(false);
    if (!res.ok) return toast.error(data.error ?? "No se pudo aplicar la acción.");
    toast.success(data.changed === 1 ? "Listo: 1 anuncio actualizado." : `Listo: ${data.changed ?? 0} anuncios actualizados.`);
    setPending(null);
    setTyped("");
    setSelected(new Set());
    load();
  }

  if (!authLoaded) return <div className="min-h-[60vh]" aria-busy="true" />;
  if (!user?.admin) return <NotFound />;

  const visible = rows ?? [];
  const allChecked = visible.length > 0 && visible.every((r) => selected.has(r.id));
  const target = pending && pending.ids.length === 1 ? visible.find((r) => r.id === pending.ids[0]) : null;
  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const bulkable = (action: Action) =>
    [...selected].filter((id) => {
      const r = visible.find((x) => x.id === id);
      return r && actionsFor(r).includes(action);
    });

  return (
    <Container className="py-12">
      <Link to="/admin" className="inline-flex items-center gap-1.5 text-[14px] font-medium text-grafito-700 hover:underline">
        <ArrowLeft className="size-4" /> Sala de control
      </Link>
      <h1 className="head mt-3 text-[34px]">Anuncios.</h1>
      <p className="mt-1 text-[15px] text-grafito-600">
        Todos los anuncios, también los despublicados y los borrados. Cada acción queda registrada.
      </p>

      <div className="mt-6 flex flex-wrap items-end gap-3">
        <label className="relative block min-w-[240px] flex-1">
          <span className="sr-only">Buscar por título o distrito</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-grafito-600" aria-hidden />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar por título o distrito"
            className={cx(fieldClass, "mt-0 pl-9")}
          />
        </label>
        <div role="group" aria-label="Filtrar por estado" className="flex flex-wrap gap-2">
          {FILTERS.map(([v, label]) => (
            <button
              key={v}
              type="button"
              aria-pressed={estado === v}
              onClick={() => setEstado(v)}
              className={cx(
                "h-10 rounded-ctl px-3 text-[14px] font-medium ring-1",
                estado === v ? "bg-negro text-crema-100 ring-negro" : "bg-crema-050 ring-piedra-250 hover:ring-negro",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {selected.size > 0 && (
        <div className="sticky top-[68px] z-10 mt-4 flex flex-wrap items-center gap-3 rounded-ctl bg-negro px-4 py-3 text-crema-100">
          <span className="text-[15px] font-semibold">{selected.size} seleccionados</span>
          {(["despublicar", "borrar", "restaurar"] as Action[]).map((a) => {
            const ids = bulkable(a);
            return (
              <Button
                key={a}
                size="sm"
                variant="outline"
                className="bg-crema-050 text-negro"
                disabled={!ids.length}
                onClick={() => setPending({ action: a, ids })}
              >
                {ACTION_TEXT[a].verb} ({ids.length})
              </Button>
            );
          })}
          <button type="button" onClick={() => setSelected(new Set())} className="text-[14px] underline underline-offset-4">
            Quitar selección
          </button>
        </div>
      )}

      {rows === null ? (
        <div className="mt-6 h-40 animate-pulse rounded-card bg-arena-200" />
      ) : visible.length === 0 ? (
        <p className="mt-8 text-[16px] text-grafito-600">No hay anuncios con ese filtro.</p>
      ) : (
        <div className="mt-6 overflow-x-auto rounded-card ring-1 ring-arena-200">
          <table className="w-full min-w-[960px] bg-crema-050 text-left text-[14px]">
            <thead className="bg-arena-200/60 text-grafito-700">
              <tr>
                <th className="w-10 px-3 py-2.5">
                  <input
                    type="checkbox"
                    aria-label="Seleccionar todos"
                    checked={allChecked}
                    onChange={() => setSelected(allChecked ? new Set() : new Set(visible.map((r) => r.id)))}
                    className="size-4 accent-negro"
                  />
                </th>
                <th className="px-3 py-2.5 font-medium">Anuncio</th>
                <th className="px-3 py-2.5 font-medium">Distrito</th>
                <th className="px-3 py-2.5 font-medium">Precio</th>
                <th className="px-3 py-2.5 font-medium">Fecha</th>
                <th className="px-3 py-2.5 font-medium">Dueño</th>
                <th className="px-3 py-2.5 font-medium">Estado</th>
                <th className="px-3 py-2.5 font-medium" title="Clics en «Escribir por WhatsApp»">WhatsApp</th>
                <th className="px-3 py-2.5 font-medium">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-arena-200">
              {visible.map((r) => {
                const st = stateOf(r);
                return (
                  <tr key={r.id} className={cx(selected.has(r.id) && "bg-crema-100")}>
                    <td className="px-3 py-3 align-top">
                      <input
                        type="checkbox"
                        aria-label={`Seleccionar ${r.title}`}
                        checked={selected.has(r.id)}
                        onChange={() => toggle(r.id)}
                        className="size-4 accent-negro"
                      />
                    </td>
                    <td className="max-w-[280px] px-3 py-3 align-top">
                      {r.deleted_at ? (
                        <span className="font-semibold">{r.title}</span>
                      ) : (
                        <Link to={`/casa/${r.id}`} className="font-semibold underline-offset-4 hover:underline">
                          {r.title}
                        </Link>
                      )}
                      <span className="block text-grafito-600">{r.type}</span>
                    </td>
                    <td className="px-3 py-3 align-top">
                      {r.zone}
                      <span className="block text-grafito-600">{r.region}</span>
                    </td>
                    <td className="px-3 py-3 align-top tabular-nums">{priceOf(r)}</td>
                    <td className="px-3 py-3 align-top tabular-nums">{date(r.created_at)}</td>
                    <td className="max-w-[200px] truncate px-3 py-3 align-top" title={r.owner_email ?? ""}>
                      {r.contact_name}
                      <span className="block truncate text-grafito-600">{r.owner_email ?? "—"}</span>
                    </td>
                    <td className="px-3 py-3 align-top">
                      <Badge tone={st.tone}>{st.label}</Badge>
                    </td>
                    <td className="px-3 py-3 align-top tabular-nums">{r.wa_clicks}</td>
                    <td className="px-3 py-3 align-top">
                      <div className="flex flex-wrap gap-1.5">
                        {actionsFor(r).map((a) => (
                          <button
                            key={a}
                            type="button"
                            onClick={() => setPending({ action: a, ids: [r.id] })}
                            className={cx(
                              "rounded-ctl px-2.5 py-1 text-[13px] font-medium ring-1",
                              a === "purgar" ? "text-error ring-error/40 hover:bg-error-bg" : "ring-piedra-250 hover:ring-negro",
                            )}
                          >
                            {ACTION_TEXT[a].verb}
                          </button>
                        ))}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {log.length > 0 && (
        <section aria-labelledby="registro-h" className="mt-12">
          <h2 id="registro-h" className="head text-[22px]">
            Registro de acciones
          </h2>
          <ul className="mt-3 divide-y divide-arena-200 rounded-card bg-crema-050 text-[14px] ring-1 ring-arena-200">
            {log.map((l, i) => (
              <li key={i} className="flex flex-wrap justify-between gap-2 px-4 py-2.5">
                <span>
                  <strong className="font-semibold">{l.admin_email}</strong> {ACTION_LOG[l.action] ?? l.action}{" "}
                  «{l.listing_title ?? l.listing_id}»
                </span>
                <span className="tabular-nums text-grafito-600">
                  {new Intl.DateTimeFormat("es", {
                    day: "numeric",
                    month: "short",
                    hour: "2-digit",
                    minute: "2-digit",
                    timeZone: "America/El_Salvador",
                  }).format(new Date(l.at))}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Modal
        open={Boolean(pending)}
        onClose={() => {
          setPending(null);
          setTyped("");
        }}
        label="Confirmar acción"
        title={pending ? ACTION_TEXT[pending.action].title : ""}
      >
        {pending && (
          <div className="space-y-4 p-6">
            <p className="text-[16px] leading-relaxed text-grafito-700">
              {pending.ids.length === 1 && target ? (
                <>
                  <strong className="font-semibold text-negro">«{target.title}»</strong>.{" "}
                </>
              ) : (
                <>
                  <strong className="font-semibold text-negro">{pending.ids.length} anuncios</strong>.{" "}
                </>
              )}
              {ACTION_TEXT[pending.action].body}
            </p>
            {pending.action === "purgar" && target && (
              <label className="block">
                <span className="text-[14px] font-medium text-grafito-700">
                  Para confirmar, escribe el título del anuncio: <strong className="text-negro">{target.title}</strong>
                </span>
                <input
                  type="text"
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  autoComplete="off"
                  className={fieldClass}
                />
              </label>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="outline" onClick={() => setPending(null)} disabled={busy}>
                Cancelar
              </Button>
              <Button
                variant={ACTION_TEXT[pending.action].tone}
                onClick={run}
                disabled={busy || (pending.action === "purgar" && typed.trim() !== target?.title.trim())}
              >
                {busy ? "Aplicando…" : ACTION_TEXT[pending.action].verb}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <p className="mt-10 text-[14px] text-grafito-600">
        <ButtonLink to="/admin" variant="outline" size="sm">
          Volver a la sala de control
        </ButtonLink>
      </p>
    </Container>
  );
}
