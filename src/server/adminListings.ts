import { del } from "@vercel/blob";
import { z } from "zod";
import type { Listing } from "@/data/types";
import { query } from "@/lib/db";
import { blobConfigured } from "./blob";
import { InputError } from "./listingInput";

/**
 * Administración de anuncios: despublicar, borrar (borrado lógico, reversible),
 * restaurar y borrar definitivamente. Todo se valida aquí, en el servidor: la ruta
 * solo responde a admins (ver /api/admin/anuncios) y cada acción queda registrada.
 */

export const ADMIN_FILTERS = ["todos", "publicados", "despublicados", "revision", "borrados"] as const;
export type AdminFilter = (typeof ADMIN_FILTERS)[number];

export const adminListQuery = z.object({
  q: z.string().trim().max(80).optional().default(""),
  estado: z.enum(ADMIN_FILTERS).optional().default("todos"),
});

export const adminActionInput = z.object({
  ids: z.array(z.string().min(1).max(120)).min(1, "Elige al menos un anuncio").max(200),
  accion: z.enum(["despublicar", "borrar", "restaurar", "purgar"]),
  /** Solo para «purgar»: el título del anuncio escrito a mano, para confirmar. */
  confirmacion: z.string().max(200).optional(),
});
export type AdminAction = z.infer<typeof adminActionInput>["accion"];

export type AdminListing = {
  id: string;
  title: string;
  type: string;
  zone: string;
  region: string;
  price_month: string | null;
  prices: Record<string, number> | null;
  created_at: string;
  published_at: string | null;
  status: string;
  deleted_at: string | null;
  owner_email: string | null;
  contact_name: string;
  wa_clicks: number;
};

const FILTER_SQL: Record<AdminFilter, string> = {
  todos: "TRUE",
  publicados: "l.deleted_at IS NULL AND l.status = 'publicada'",
  despublicados: "l.deleted_at IS NULL AND l.status IN ('rechazada', 'pausada')",
  revision: "l.deleted_at IS NULL AND l.status = 'pendiente'",
  borrados: "l.deleted_at IS NOT NULL",
};

/** Todos los anuncios (publicados, despublicados y borrados), con búsqueda y filtro. */
export async function listForAdmin(q: string, estado: AdminFilter) {
  const like = q ? `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : "";
  return query<AdminListing>(
    `SELECT l.id, l.title, l.type, l.zone, l.region, l.price_month, l.data->'prices' AS prices,
            l.created_at, l.published_at, l.status, l.deleted_at, u.email AS owner_email, l.contact_name,
            (SELECT count(*)::int FROM contact_clicks c WHERE c.listing_id = l.id) AS wa_clicks
       FROM listings l LEFT JOIN users u ON u.id = l.user_id
      WHERE ${FILTER_SQL[estado]}
        AND ($1 = '' OR l.title ILIKE $1 OR l.zone ILIKE $1 OR l.region ILIKE $1)
      ORDER BY l.created_at DESC
      LIMIT 500`,
    [like],
  );
}

/** Últimas acciones del admin, para el registro visible en el panel. */
export function adminLog(limit = 50) {
  return query<{ admin_email: string; listing_id: string; listing_title: string | null; action: string; at: string }>(
    "SELECT admin_email, listing_id, listing_title, action, at FROM admin_actions ORDER BY at DESC LIMIT $1",
    [limit],
  );
}

async function log(adminEmail: string, rows: { id: string; title: string }[], action: AdminAction) {
  if (!rows.length) return;
  await query(
    `INSERT INTO admin_actions (admin_email, listing_id, listing_title, action)
     SELECT $1, x.id, x.title, $3 FROM jsonb_to_recordset($2::jsonb) AS x(id text, title text)`,
    [adminEmail, JSON.stringify(rows), action],
  );
}

/** Fotos propias (Vercel Blob) de un anuncio: portada, galería y las del plano viejo. */
function blobPhotos(data: Listing): string[] {
  const all = [data.cover, ...(data.photos ?? [])];
  for (const f of data.floors ?? []) {
    for (const r of f.rooms) all.push(...r.photos, r.view?.photo ?? "");
  }
  return [...new Set(all.filter((u) => /^https:\/\/[a-z0-9-]+\.public\.blob\.vercel-storage\.com\//i.test(u ?? "")))];
}

/**
 * Aplica una acción a uno o varios anuncios. Devuelve cuántos cambiaron.
 * - despublicar: lo oculta del sitio sin borrarlo (queda «No publicado»; su dueño no
 *   lo puede volver a publicar solo).
 * - borrar: borrado lógico (deleted_at). Sale del sitio, de /explorar, de las búsquedas
 *   y del sitemap, y su enlace da 404. Se puede restaurar.
 * - restaurar: un borrado vuelve a como estaba; un despublicado vuelve a publicarse.
 * - purgar: solo anuncios ya borrados, de uno en uno y escribiendo su título. Elimina
 *   el registro y sus fotos. No se puede deshacer.
 */
export async function adminAction(adminEmail: string, input: z.infer<typeof adminActionInput>) {
  const { ids, accion } = input;
  let rows: { id: string; title: string }[] = [];

  if (accion === "despublicar") {
    rows = await query(
      `UPDATE listings SET status = 'rechazada', review_reason = 'Despublicado por el equipo', updated_at = now()
        WHERE id = ANY($1) AND deleted_at IS NULL AND status <> 'rechazada'
        RETURNING id, title`,
      [ids],
    );
  } else if (accion === "borrar") {
    rows = await query(
      `UPDATE listings SET deleted_at = now(), updated_at = now()
        WHERE id = ANY($1) AND deleted_at IS NULL RETURNING id, title`,
      [ids],
    );
  } else if (accion === "restaurar") {
    rows = await query(
      `UPDATE listings
          SET status = CASE WHEN deleted_at IS NULL THEN 'publicada' ELSE status END,
              review_reason = CASE WHEN deleted_at IS NULL THEN NULL ELSE review_reason END,
              published_at = CASE WHEN deleted_at IS NULL THEN COALESCE(published_at, now()) ELSE published_at END,
              deleted_at = NULL, updated_at = now()
        WHERE id = ANY($1) AND (deleted_at IS NOT NULL OR status <> 'publicada')
        RETURNING id, title`,
      [ids],
    );
  } else {
    if (ids.length !== 1) throw new InputError("Borrar definitivamente se hace de uno en uno.");
    const [target] = await query<{ id: string; title: string; data: Listing }>(
      "SELECT id, title, data FROM listings WHERE id = $1 AND deleted_at IS NOT NULL",
      [ids[0]],
    );
    if (!target) throw new InputError("Solo se puede borrar definitivamente un anuncio que ya está borrado.");
    if ((input.confirmacion ?? "").trim() !== target.title.trim()) {
      throw new InputError("Para confirmar, escribe el título del anuncio exactamente igual.");
    }
    const photos = blobPhotos(target.data);
    if (photos.length && blobConfigured()) {
      // Si las fotos no se pueden borrar, el anuncio tampoco: mejor reintentar que dejar fotos huérfanas.
      await del(photos);
    }
    rows = await query("DELETE FROM listings WHERE id = $1 AND deleted_at IS NOT NULL RETURNING id, title", [target.id]);
  }

  await log(adminEmail, rows, accion);
  return { changed: rows.length };
}
