"use client";

import { useCallback, useEffect, useState } from "react";
import { Badge, Button, ButtonLink, Container, Segmented } from "../components/ui";
import { Link } from "../lib/router";
import { useStore } from "../lib/store";
import { AdminAnalytics } from "./AdminAnalytics";
import { AdminPayments } from "./AdminPayments";
import { AdminReports } from "./AdminReports";
import { NotFound } from "./NotFound";

type Status = "pendiente" | "publicada" | "rechazada" | "pausada";
type ListingRow = {
  id: string;
  status: Status;
  title: string;
  type: string;
  zone: string;
  region: string;
  price_month: string | null;
  contact_name: string;
  contact_whatsapp: string;
  owner_email: string | null;
  edited_at: string | null;
  featured_until: string | null;
  review_reason: string | null;
  created_at: string;
};
type UserRow = {
  id: string;
  email: string;
  name: string;
  whatsapp: string | null;
  verified: boolean;
  listings: number;
  created_at: string;
};
type WaitRow = {
  nombre: string;
  email: string;
  whatsapp: string;
  tipo_usuario: string;
  departamento: string;
  origen: string | null;
  created_at: string;
};
type Overview = {
  waitlist: WaitRow[];
  listings: ListingRow[];
  users: UserRow[];
  totals: Record<string, number>;
  services: { correo: boolean; fotos: boolean };
};
type Tab = "resumen" | "visitas" | "pagos" | "reportes" | "anuncios" | "usuarios" | "espera";

const TONE = { pendiente: "aviso", publicada: "exito", rechazada: "error", pausada: "neutral" } as const;
const when = (iso: string) =>
  new Intl.DateTimeFormat("es", { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));

/**
 * Sala de administración. Solo responde a cuentas verificadas cuyo correo está
 * en ADMIN_EMAILS; para cualquier otra persona esta página no existe.
 */
export function Admin() {
  const { user, authLoaded } = useStore();
  const [data, setData] = useState<Overview | null>(null);
  const [tab, setTab] = useState<Tab>("resumen");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const res = await fetch("/api/admin");
    if (res.ok) setData((await res.json()) as Overview);
    else setError("No se pudo cargar el panel.");
  }, []);

  useEffect(() => {
    if (user?.admin) load();
  }, [user, load]);

  async function setStatus(id: string, status: Status | { destacar: number }) {
    setBusy(true);
    setError("");
    const res = await fetch("/api/admin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(typeof status === "string" ? { id, status } : { id, ...status }),
    });
    if (!res.ok) setError("No se pudo actualizar el anuncio.");
    await load();
    setBusy(false);
  }

  if (!authLoaded) return <div className="min-h-[60vh]" aria-busy="true" />;
  if (!user?.admin) return <NotFound />;
  if (!data) return <Container className="py-16">{error || "Cargando…"}</Container>;

  const t = data.totals;
  const pending = data.listings.filter((l) => l.status === "pendiente");

  return (
    <Container className="py-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="label text-terracota-700">Administración</p>
          <h1 className="head mt-2 text-[34px]">Sala de control.</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <ButtonLink to="/admin/anuncios" variant="ink" size="sm">
            Administrar anuncios
          </ButtonLink>
          <Button variant="outline" size="sm" onClick={load} disabled={busy}>
            Actualizar
          </Button>
        </div>
      </div>

      <Segmented
        label="Sección"
        className="mt-8"
        value={tab}
        onChange={setTab}
        options={[
          { value: "resumen", label: "Resumen" },
          { value: "visitas", label: "Visitas" },
          { value: "pagos", label: "Pagos" },
          { value: "reportes", label: `Reportes${t.reports_open ? ` (${t.reports_open})` : ""}` },
          { value: "anuncios", label: `Anuncios${pending.length ? ` (${pending.length})` : ""}` },
          { value: "usuarios", label: "Usuarios" },
          { value: "espera", label: `Lista de espera (${data.waitlist.length})` },
        ]}
      />
      {error && (
        <p role="alert" className="mt-4 text-[15px] font-medium text-error">
          {error}
        </p>
      )}

      {tab === "visitas" && <AdminAnalytics />}
      {tab === "pagos" && <AdminPayments />}
      {tab === "reportes" && <AdminReports onChange={load} />}

      {tab === "resumen" && (
        <>
          <dl className="mt-8 grid grid-cols-2 gap-4 lg:grid-cols-4">
            {[
              ["Marcados por el filtro", t.listings_pending, `${t.listings_published} publicados de ${t.listings}`],
              ["Usuarios", t.users, `${t.users_verified} verificados · +${t.users_week} esta semana`],
              ["Mensajes de chat", t.messages, `${t.conversations} conversaciones · +${t.messages_week} esta semana`],
              ["Anuncios nuevos", t.listings_week, "en los últimos 7 días"],
              ["Lista de espera", t.waitlist, `${t.waitlist_owners} propietarios`],
            ].map(([label, value, hint]) => (
              <div key={label} className="rounded-card bg-crema-050 p-5 ring-1 ring-arena-200">
                <dt className="text-[14px] text-grafito-600">{label}</dt>
                <dd className="mt-1 text-[34px] font-semibold tabular-nums leading-none tracking-[-0.03em]">
                  {value}
                </dd>
                <dd className="mt-2 text-[14px] text-grafito-600">{hint}</dd>
              </div>
            ))}
          </dl>

          <h2 className="head mt-12 text-[22px]">Servicios.</h2>
          <ul className="mt-4 divide-y divide-arena-200 rounded-card bg-crema-050 text-[15px] ring-1 ring-arena-200">
            {[
              ["Base de datos", true, "Conectada"],
              ["Correo (códigos y avisos)", data.services.correo, data.services.correo ? "Configurado" : "Falta RESEND_API_KEY o MAIL_FROM: nadie puede verificar su cuenta"],
              ["Fotos propias (Vercel Blob)", data.services.fotos, data.services.fotos ? "Conectado" : "Sin conectar: solo fotos de muestra"],
            ].map(([name, ok, note]) => (
              <li key={name as string} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <span className="font-medium">{name}</span>
                <Badge tone={ok ? "exito" : "aviso"}>{note}</Badge>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-[14px] leading-relaxed text-grafito-600">
            Visitas y velocidad: pestañas Analytics y Speed Insights del proyecto en Vercel. Errores
            del servidor: pestaña Logs. Los chats privados se cuentan aquí, pero no se muestran.
          </p>
        </>
      )}

      {tab === "anuncios" &&
        (data.listings.length === 0 ? (
          <p className="mt-8 text-[16px] text-grafito-600">Todavía no hay anuncios enviados.</p>
        ) : (
          <ul className="mt-8 divide-y divide-arena-200 rounded-card bg-crema-050 ring-1 ring-arena-200">
            {data.listings.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-4 p-5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={TONE[l.status]}>{l.status}</Badge>
                    {l.edited_at && <Badge tone="info">Editado {when(l.edited_at)}</Badge>}
                    {l.featured_until && new Date(l.featured_until) > new Date() && (
                      <Badge tone="neutral">Destacado hasta {when(l.featured_until)}</Badge>
                    )}
                    <span className="text-[16px] font-semibold">{l.title}</span>
                  </div>
                  <p className="mt-1 text-[14px] text-grafito-600">
                    {l.type} · {l.zone}, {l.region}
                    {l.price_month ? ` · $${Number(l.price_month)} / mes` : ""} · {when(l.created_at)}
                  </p>
                  {l.review_reason && (
                    <p className="mt-1 text-[14px] font-medium text-aviso">Filtro automático: {l.review_reason}</p>
                  )}
                  <p className="mt-1 text-[14px] text-grafito-700">
                    {l.contact_name} · {l.contact_whatsapp}
                    {l.owner_email ? ` · ${l.owner_email}` : ""}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    to={`/publicar?editar=${encodeURIComponent(l.id)}`}
                    className="text-[14px] font-medium underline underline-offset-4"
                  >
                    Editar
                  </Link>
                  <Link to={`/casa/${l.id}`} className="text-[14px] font-medium underline underline-offset-4">
                    Ver ficha
                  </Link>
                  {l.status !== "publicada" && (
                    <Button variant="primary" size="sm" disabled={busy} onClick={() => setStatus(l.id, "publicada")}>
                      Publicar
                    </Button>
                  )}
                  {l.status === "publicada" && (
                    <Button variant="outline" size="sm" disabled={busy} onClick={() => setStatus(l.id, "pausada")}>
                      Pausar
                    </Button>
                  )}
                  {l.featured_until && new Date(l.featured_until) > new Date() && (
                    <Button variant="outline" size="sm" disabled={busy} onClick={() => setStatus(l.id, { destacar: 0 })}>
                      Quitar destacado
                    </Button>
                  )}
                  {l.status !== "rechazada" && (
                    <form
                      className="flex items-center gap-1.5"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const days = Number(new FormData(e.currentTarget).get("dias"));
                        if (days >= 1 && days <= 365) setStatus(l.id, { destacar: days });
                      }}
                    >
                      <label className="sr-only" htmlFor={`dias-${l.id}`}>Días destacado</label>
                      <input
                        id={`dias-${l.id}`}
                        name="dias"
                        type="number"
                        min={1}
                        max={365}
                        defaultValue={7}
                        className="h-9 w-16 rounded-ctl bg-crema-050 px-2 text-[14px] tabular-nums ring-1 ring-piedra-250"
                      />
                      <Button type="submit" variant="outline" size="sm" disabled={busy}>
                        días gratis ★
                      </Button>
                    </form>
                  )}
                  {l.status !== "rechazada" && (
                    <Button variant="ghost" size="sm" disabled={busy} onClick={() => setStatus(l.id, "rechazada")}>
                      Rechazar
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ))}

      {tab === "usuarios" && (
        <ul className="mt-8 divide-y divide-arena-200 rounded-card bg-crema-050 ring-1 ring-arena-200">
          {data.users.map((u) => (
            <li key={u.id} className="flex flex-wrap items-center justify-between gap-3 p-5">
              <div className="min-w-0">
                <p className="text-[16px] font-semibold">{u.name}</p>
                <p className="text-[14px] text-grafito-700">
                  {u.email}
                  {u.whatsapp ? ` · ${u.whatsapp}` : ""}
                </p>
                <p className="text-[14px] text-grafito-600">
                  Desde {when(u.created_at)} · {u.listings} {u.listings === 1 ? "anuncio" : "anuncios"}
                </p>
              </div>
              <Badge tone={u.verified ? "exito" : "aviso"}>
                {u.verified ? "Correo verificado" : "Sin verificar"}
              </Badge>
            </li>
          ))}
        </ul>
      )}

      {tab === "espera" &&
        (data.waitlist.length === 0 ? (
          <p className="mt-8 text-[16px] text-grafito-600">Nadie en la lista de espera todavía.</p>
        ) : (
          <ul className="mt-8 divide-y divide-arena-200 rounded-card bg-crema-050 ring-1 ring-arena-200">
            {data.waitlist.map((w) => (
              <li key={w.email} className="flex flex-wrap items-center justify-between gap-3 p-5">
                <div className="min-w-0">
                  <p className="text-[16px] font-semibold">{w.nombre}</p>
                  <p className="text-[14px] text-grafito-700">
                    {w.email} · <span className="tabular-nums">{w.whatsapp}</span>
                  </p>
                  <p className="text-[14px] text-grafito-600">
                    {w.departamento} · {when(w.created_at)}
                    {w.origen && w.origen !== "organico" ? ` · vino de ${w.origen}` : ""}
                  </p>
                </div>
                <Badge tone={w.tipo_usuario === "propietario" ? "info" : "neutral"}>
                  {w.tipo_usuario === "propietario" ? "Tiene inmueble" : "Busca alquiler"}
                </Badge>
              </li>
            ))}
          </ul>
        ))}
    </Container>
  );
}
