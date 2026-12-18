import { randomBytes } from "node:crypto";
import type { Listing, ListingStatus, PropertyType } from "@/data/types";
import { query } from "@/lib/db";
import { sendListingFlagged, mailConfigured } from "./mail";
import { locateIssues, reviewListing } from "./moderation";
import { FOUNDER_UNTIL } from "@/lib/founder";
import { approx } from "@/lib/approx";
import { summaryFrom } from "@/lib/summary";
import { fichaCompleta } from "@/lib/fichaCompleta";
import { normalizeWhatsapp } from "@/lib/listingRules";
import { abs } from "@/lib/site";
import { PROPERTY_NOUN } from "@/data/property";
import { finalizeListing, InputError, listingInput, type ListingInput } from "./listingInput";

export { InputError, listingInput, type ListingInput };

/* ——— Lectura y escritura ——— */

type ListingRow = {
  id: string;
  status: ListingStatus;
  data: Listing;
  contact_name: string;
  published_at: string | null;
  created_at: string;
  promoted?: boolean;
};

function slugify(title: string) {
  return (
    title
      .toLowerCase()
      .normalize("NFD")
      .replace(/\p{Diacritic}/gu, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 60) || "propiedad"
  );
}

const day = (value: string | Date) => new Date(value).toISOString().slice(0, 10);

function toListing(row: ListingRow): Listing {
  return {
    ...row.data,
    id: row.id,
    status: row.status,
    contactName: row.contact_name,
    publishedAt: day(row.published_at ?? row.created_at),
    promoted: row.promoted || undefined,
    // Anuncios viejos sin galería ni área: sin insignia, nada que inventar.
    complete: fichaCompleta(row.data.extra, row.data.area) || undefined,
    floors: row.data.floors ?? [],
  };
}

/** Publicados en un distrito o en todo un departamento (por nombre). */
export async function listPublishedIn(place: { districtId?: number; department?: string }) {
  const rows = await query<ListingRow>(
    `SELECT id, status, data, contact_name, published_at, created_at, (featured_until > now()) IS TRUE AS promoted
       FROM listings
      WHERE status = 'publicada' AND deleted_at IS NULL
        AND ($1::int IS NULL OR district_id = $1)
        AND ($2::text IS NULL OR region = $2)
      ORDER BY (featured_until > now()) IS TRUE DESC, complete DESC, published_at DESC NULLS LAST
      LIMIT 60`,
    [place.districtId ?? null, place.department ?? null],
  );
  // Páginas públicas por zona: ubicación aproximada.
  return rows.map((r) => {
    const l = toListing(r);
    return { ...l, lat: approx(l.lat), lng: approx(l.lng) };
  });
}

/** Lo mínimo de cada publicado, para el sitemap y para saber qué zonas tienen oferta. */
export async function publishedIndex() {
  return query<{ id: string; district_id: number | null; region: string; updated_at: string }>(
    `SELECT id, district_id, region, updated_at FROM listings WHERE status = 'publicada' AND deleted_at IS NULL
      ORDER BY updated_at DESC LIMIT 5000`,
  );
}

/** Una ficha por id. Las no publicadas solo las ven quien las subió y el admin. */
export async function getListing(
  id: string,
  userId?: string | null,
  admin = false,
): Promise<Listing | null> {
  const rows = await query<
    ListingRow & {
      user_id: string | null;
      review_reason: string | null;
      host_month: string | null;
      host_verified: boolean | null;
      host_founder: boolean | null;
      host_listings: number | null;
      show_whatsapp: boolean;
      deleted: boolean;
    }
  >(
    `SELECT l.id, l.status, l.data, l.contact_name, l.published_at, l.created_at, l.user_id::text AS user_id,
            (l.featured_until > now()) IS TRUE AS promoted, l.review_reason, l.show_whatsapp,
            (l.deleted_at IS NOT NULL) AS deleted,
            -- Solo mes y año (hora de El Salvador): es lo único que se muestra.
            to_char(u.created_at AT TIME ZONE 'America/El_Salvador', 'YYYY-MM') AS host_month,
            (u.email_verified_at IS NOT NULL) AS host_verified,
            (u.created_at < $2) AS host_founder,
            (SELECT count(*)::int FROM listings o WHERE o.user_id = l.user_id AND o.status = 'publicada' AND o.deleted_at IS NULL) AS host_listings
       FROM listings l LEFT JOIN users u ON u.id = l.user_id
      WHERE l.id = $1`,
    [id, FOUNDER_UNTIL],
  );
  const row = rows[0];
  if (!row) return null;
  // Borrado por el admin: para todos los demás (también su dueño) es como si no existiera (404).
  if (row.deleted && !admin) return null;
  const mine = Boolean(userId) && userId === row.user_id;
  // Lo no publicado lo ve su dueño; el admin también, para poder revisarlo.
  if (row.status !== "publicada" && !mine && !admin) return null;
  const listing = toListing(row);
  // El público recibe la ubicación aproximada; el dueño y el admin, la exacta.
  if (!mine && !admin) {
    listing.lat = approx(listing.lat);
    listing.lng = approx(listing.lng);
  }
  // Botón de WhatsApp: solo la bandera. El número nunca va en la página (se arma al hacer clic).
  if (row.show_whatsapp) listing.whatsapp = true;
  // Quién publica (HU-04): solo datos ciertos que salen de la cuenta, nunca escritos a mano.
  if (row.host_month) {
    listing.host = {
      since: `${row.host_month}-15T12:00:00Z`,
      verified: Boolean(row.host_verified),
      founder: Boolean(row.host_founder),
      listings: row.host_listings ?? 0,
    };
  }
  // El motivo de revisión y dónde corregirlo: solo para su dueño (y el admin).
  if ((mine || admin) && row.status === "pendiente" && row.review_reason) {
    listing.review = reviewFor(row.review_reason, row.data);
  }
  return { ...listing, isNew: mine || undefined };
}

/** Motivo de revisión guardado + el campo exacto donde se corrige cada cosa. */
function reviewFor(reason: string, data: Listing): NonNullable<Listing["review"]> {
  // Un reporte lo revisa una persona: editar no lo publica solo.
  const reported = reason.startsWith("Reportado por");
  return { reason, reported, issues: reported ? [] : locateIssues(data) };
}

type Place = { district: string; municipality: string; department: string };

/**
 * Valida el distrito y arma la ficha y las columnas a partir del formulario.
 * `previous` es la ficha guardada al editar (null si es un anuncio nuevo): de ahí
 * salen el plano y los plazos cortos que un anuncio viejo conserva.
 */
async function prepare(input: ListingInput, previous: Listing | null) {
  const { contact, plan, districtId, floors: _ignored, ...fields } = input;
  void _ignored;
  const { floors, photos, cover, prices, conditions } = finalizeListing(input, previous);
  const places = await query<Place>(
    `SELECT d.name AS district, m.name AS municipality, p.name AS department
       FROM districts d
       JOIN municipalities m ON m.id = d.municipality_id
       JOIN departments p ON p.id = m.department_id
      WHERE d.id = $1`,
    [districtId],
  );
  const place = places[0];
  if (!place) throw new InputError("Elige el distrito donde está la propiedad.");

  const { bedrooms, bathrooms } = fields;
  // El área la declara el dueño (opcional). Nunca se inventa: sin dato, queda vacía.
  const area = input.area && input.area > 0 ? Math.round(input.area * 10) / 10 : null;

  // Todo lo que suena a respaldo de AlquilasYa lo decide el servidor, nunca el formulario.
  const roomsText = bedrooms === 0 ? "1 ambiente" : `${bedrooms} ${bedrooms === 1 ? "habitación" : "habitaciones"}`;
  const summary =
    fields.summary?.trim() ||
    summaryFrom(fields.description, `${fields.type} de ${roomsText}${area ? ` y ${area} m²` : ""} en ${place.district}, ${place.department}.`);

  const data: Omit<Listing, "id"> = {
    ...fields,
    summary,
    zone: place.district,
    region: place.department,
    municipality: place.municipality,
    districtId,
    colonia: fields.colonia || undefined,
    conditions,
    prices,
    floors,
    photos,
    cover,
    bedrooms,
    bathrooms,
    area,
    ownerId: "anunciante",
    verified: { identity: false, deed: false },
    rating: { score: 0, count: 0, fidelity: 0 },
    reviews: [],
    promoted: false,
    instantApproval: false,
    nearby: [],
    publishedAt: day(new Date()),
  };

  /** Columnas $2…$18, en el orden que usan el INSERT y el UPDATE. */
  const columns = [
    fields.title,
    fields.type,
    place.district,
    place.department,
    bedrooms,
    bathrooms,
    area,
    prices.mes ?? null,
    fields.deposit,
    contact.name,
    contact.whatsapp,
    contact.email || null,
    plan,
    districtId,
    fields.lat,
    fields.lng,
  ];
  // Filtro automático sobre todo lo que escribió la persona (no sobre el contacto).
  const review = reviewListing({ title: fields.title, text: fields, priceMonth: prices.mes ?? null });
  const complete = fichaCompleta(data.extra, area);
  return { data, columns, place, title: fields.title, review, complete, showWhatsapp: contact.showWhatsapp };
}

export async function createListing(input: ListingInput, owner: { id: string; email: string }) {
  const { data, columns, place, title, review, complete, showWhatsapp } = await prepare(input, null);
  columns[11] ??= owner.email;
  // Sin aprobación manual: lo limpio se publica ya; lo dudoso queda en revisión con su motivo.
  const status: ListingStatus = review.ok ? "publicada" : "pendiente";
  const reason = review.ok ? null : review.reasons.join(" · ");
  const base = slugify(`${title} ${place.district}`);

  for (let attempt = 0; attempt < 5; attempt++) {
    const id = attempt === 0 ? base : `${base}-${randomBytes(2).toString("hex")}`;
    const rows = await query<{ id: string }>(
      `INSERT INTO listings
         (id, title, type, zone, region, bedrooms, bathrooms, area, price_month, deposit,
          contact_name, contact_whatsapp, contact_email, plan, district_id, lat, lng, data, user_id,
          status, review_reason, published_at, complete, show_whatsapp)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18::jsonb,$19,
               $20, $21, CASE WHEN $20 = 'publicada' THEN now() END, $22, $23)
       ON CONFLICT (id) DO NOTHING
       RETURNING id`,
      [id, ...columns, JSON.stringify({ ...data, id }), owner.id, status, reason, complete, showWhatsapp],
    );
    if (rows[0]) {
      if (!review.ok) await flaggedNotice(owner.email, title, rows[0].id, review.reasons);
      return { id: rows[0].id, status, reasons: review.reasons };
    }
  }
  throw new Error("No se pudo generar un identificador para el anuncio.");
}

/**
 * Edición por su dueño o por el admin. Conserva la dirección (id). El texto nuevo pasa
 * otra vez por el filtro: si queda limpio, un anuncio en revisión se publica solo; si
 * algo suena mal, uno publicado vuelve a revisión. Uno rechazado vuelve a revisión
 * (lo rechazó una persona). Lo que edita el admin no pasa por el filtro.
 */
export async function updateListing(
  id: string,
  input: ListingInput,
  editor: { id: string; email: string; admin?: boolean },
) {
  const [stored] = await query<{ data: Listing }>(
    "SELECT data FROM listings WHERE id = $1 AND ((user_id = $2 AND deleted_at IS NULL) OR $3)",
    [id, editor.id, Boolean(editor.admin)],
  );
  if (!stored) return null;
  const { data, columns, review, complete, showWhatsapp } = await prepare(input, stored.data);
  const clean = review.ok || Boolean(editor.admin);
  const reason = clean ? null : review.reasons.join(" · ");
  const rows = await query<{ id: string; status: ListingStatus; review_reason: string | null; owner_email: string | null }>(
    `UPDATE listings SET
        title = $2, type = $3, zone = $4, region = $5, bedrooms = $6, bathrooms = $7, area = $8,
        price_month = $9, deposit = $10, contact_name = $11, contact_whatsapp = $12,
        contact_email = $13, plan = $14, district_id = $15, lat = $16, lng = $17,
        data = $18::jsonb, complete = $23, show_whatsapp = $24,
        status = CASE
                   WHEN status = 'rechazada' THEN 'pendiente'
                   -- Oculto por reportes: solo el admin lo vuelve a publicar.
                   WHEN status = 'pendiente' AND review_reason LIKE 'Reportado por %' AND NOT $20 THEN 'pendiente'
                   WHEN status IN ('publicada', 'pendiente') AND $21 THEN 'publicada'
                   WHEN status = 'publicada' THEN 'pendiente'
                   ELSE status END,
        published_at = CASE WHEN status = 'pendiente' AND $21 THEN COALESCE(published_at, now()) ELSE published_at END,
        review_reason = CASE
                          WHEN status = 'rechazada' THEN review_reason
                          WHEN review_reason LIKE 'Reportado por %' AND NOT $20 THEN review_reason
                          ELSE $22 END,
        edited_at = now(), updated_at = now()
      WHERE id = $1 AND (user_id = $19 OR $20)
      RETURNING id, status, review_reason, (SELECT email FROM users WHERE id = listings.user_id) AS owner_email`,
    // El admin puede corregir cualquier anuncio; el dueño sigue siendo el mismo.
    [id, ...columns, JSON.stringify({ ...data, id }), editor.id, Boolean(editor.admin), clean, reason, complete, showWhatsapp],
  );
  const row = rows[0];
  if (row && !clean && row.status === "pendiente" && row.owner_email) {
    await flaggedNotice(row.owner_email, data.title, row.id, review.reasons);
  }
  return row ? { id: row.id, status: row.status, reasons: clean ? [] : review.reasons } : null;
}

/** Lo que necesita el formulario para editar: la ficha y los datos de contacto. Solo para su dueño o el admin. */
export async function getListingForEdit(id: string, userId: string, admin = false) {
  const rows = await query<{
    data: Listing;
    status: ListingStatus;
    contact_name: string;
    contact_whatsapp: string;
    contact_email: string | null;
    review_reason: string | null;
    show_whatsapp: boolean;
  }>(
    `SELECT data, status, contact_name, contact_whatsapp, contact_email, review_reason, show_whatsapp
       FROM listings WHERE id = $1 AND ((user_id = $2 AND deleted_at IS NULL) OR $3)`,
    [id, userId, admin],
  );
  const row = rows[0];
  if (!row) return null;
  const review = row.status === "pendiente" && row.review_reason ? reviewFor(row.review_reason, row.data) : undefined;
  return {
    listing: { ...row.data, id, status: row.status, review },
    contact: {
      name: row.contact_name,
      whatsapp: row.contact_whatsapp,
      email: row.contact_email ?? "",
      showWhatsapp: row.show_whatsapp,
    },
  };
}

/** Correo al dueño con lo que el filtro marcó. Si el correo falla, el anuncio igual queda guardado. */
async function flaggedNotice(to: string, title: string, id: string, reasons: string[]) {
  if (!mailConfigured()) return;
  await sendListingFlagged(to, title, id, reasons).catch((error) => console.error("aviso de filtro", error));
}

/* ——— Panel de quien publica ——— */

export async function accountOverview(userId: string) {
  const rows = await query<{ status: string; review_reason: string | null; data: Listing | null }>(
    `SELECT id, status, title, type, zone, region, price_month, created_at, published_at, edited_at, featured_until, review_reason,
            CASE WHEN status = 'pendiente' AND review_reason IS NOT NULL THEN data END AS data
       FROM listings WHERE user_id = $1 AND deleted_at IS NULL ORDER BY created_at DESC`,
    [userId],
  );
  // Para cada anuncio en revisión, el campo exacto donde se corrige (botón «Corregir»).
  const listings = rows.map(({ data, ...l }) => ({
    ...l,
    review: data && l.review_reason ? reviewFor(l.review_reason, data) : null,
  }));
  const payments = await query(
    `SELECT id, listing_id, listing_title, plan, days, amount, status, created_at, paid_at
       FROM payments WHERE user_id = $1 AND status = 'pagada' ORDER BY created_at DESC LIMIT 30`,
    [userId],
  );
  return { listings, payments };
}

/** Quien publica puede pausar, reactivar (vuelve a salir al instante) o borrar su anuncio. */
export async function ownerAction(userId: string, id: string, action: "pausar" | "reactivar" | "borrar") {
  if (action === "borrar") {
    const rows = await query<{ id: string }>(
      "DELETE FROM listings WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL RETURNING id",
      [id, userId],
    );
    return Boolean(rows[0]);
  }
  const rows = await query<{ id: string }>(
    action === "pausar"
      ? `UPDATE listings SET status = 'pausada', updated_at = now()
          WHERE id = $1 AND user_id = $2 AND status = 'publicada' AND deleted_at IS NULL RETURNING id`
      : `UPDATE listings SET status = CASE WHEN review_reason IS NULL THEN 'publicada' ELSE 'pendiente' END,
                updated_at = now()
          WHERE id = $1 AND user_id = $2 AND status = 'pausada' AND deleted_at IS NULL RETURNING id`,
    [id, userId],
  );
  return Boolean(rows[0]);
}

/* ——— Moderación ——— */

export async function adminOverview() {
  const [listings, users, waitlist, totals] = await Promise.all([
    query(
      `SELECT l.id, l.status, l.title, l.type, l.zone, l.region, l.price_month, l.contact_name,
              l.contact_whatsapp, l.contact_email, l.created_at, l.published_at, l.edited_at, l.featured_until, l.review_reason, u.email AS owner_email
         FROM listings l LEFT JOIN users u ON u.id = l.user_id
        ORDER BY l.created_at DESC LIMIT 200`,
    ),
    query(
      `SELECT u.id::text AS id, u.email, u.name, u.whatsapp, u.created_at,
              (u.email_verified_at IS NOT NULL) AS verified,
              (SELECT count(*)::int FROM listings l WHERE l.user_id = u.id) AS listings
         FROM users u ORDER BY u.created_at DESC LIMIT 200`,
    ),
    query(
      `SELECT nombre, email, whatsapp, tipo_usuario, departamento, origen, created_at
         FROM waitlist ORDER BY created_at DESC LIMIT 500`,
    ),
    // Monitoreo: totales y actividad de los últimos 7 días. Del chat solo se cuenta, no se lee.
    query(
      `SELECT
        (SELECT count(*)::int FROM users) AS users,
        (SELECT count(*)::int FROM users WHERE email_verified_at IS NOT NULL) AS users_verified,
        (SELECT count(*)::int FROM users WHERE created_at > now() - interval '7 days') AS users_week,
        (SELECT count(*)::int FROM listings) AS listings,
        (SELECT count(*)::int FROM listings WHERE status = 'publicada' AND deleted_at IS NULL) AS listings_published,
        (SELECT count(*)::int FROM listings WHERE status = 'pendiente') AS listings_pending,
        (SELECT count(*)::int FROM listings WHERE created_at > now() - interval '7 days') AS listings_week,
        (SELECT count(*)::int FROM conversations) AS conversations,
        (SELECT count(*)::int FROM messages) AS messages,
        (SELECT count(*)::int FROM messages WHERE created_at > now() - interval '7 days') AS messages_week,
        (SELECT count(*)::int FROM waitlist) AS waitlist,
        (SELECT count(*)::int FROM waitlist WHERE tipo_usuario = 'propietario') AS waitlist_owners,
        (SELECT count(DISTINCT listing_id)::int FROM reports WHERE status = 'abierto') AS reports_open`,
    ),
  ]);
  return { listings, users, waitlist, totals: totals[0] };
}

export async function setListingStatus(id: string, status: ListingStatus) {
  const rows = await query<{ id: string }>(
    `UPDATE listings
        SET status = $2,
            updated_at = now(),
            published_at = CASE WHEN $2 = 'publicada' THEN COALESCE(published_at, now()) ELSE published_at END,
            review_reason = CASE WHEN $2 = 'publicada' THEN NULL ELSE review_reason END
      WHERE id = $1
      RETURNING id`,
    [id, status],
  );
  return Boolean(rows[0]);
}

/**
 * Destacado manual desde admin (cortesía o corrección), sin cobro. Con días > 0
 * publica el anuncio si estaba en revisión y suma los días; con 0 lo quita.
 */
export async function setFeatured(id: string, days: number) {
  const rows = await query<{ id: string }>(
    days > 0
      ? `UPDATE listings
            SET featured_until = GREATEST(COALESCE(featured_until, now()), now()) + make_interval(days => $2),
                status = CASE WHEN status = 'pendiente' THEN 'publicada' ELSE status END,
                published_at = CASE WHEN status = 'pendiente' THEN COALESCE(published_at, now()) ELSE published_at END,
                review_reason = CASE WHEN status = 'pendiente' THEN NULL ELSE review_reason END,
                updated_at = now()
          WHERE id = $1 RETURNING id`
      : `UPDATE listings SET featured_until = NULL, updated_at = now() WHERE id = $1 AND $2 = 0 RETURNING id`,
    [id, days],
  );
  return Boolean(rows[0]);
}

/* ——— Contacto por WhatsApp ——— */

/**
 * Enlace de WhatsApp para un anuncio publicado que tiene el botón activo, con el
 * mensaje ya escrito. Se arma al hacer clic (el número no va en el HTML, para que
 * no lo recojan robots) y cada clic queda contado para medir contactos reales.
 */
export async function whatsappLink(id: string): Promise<string | null> {
  const [row] = await query<{ type: PropertyType; zone: string; contact_whatsapp: string }>(
    `SELECT type, zone, contact_whatsapp FROM listings
      WHERE id = $1 AND status = 'publicada' AND show_whatsapp AND deleted_at IS NULL`,
    [id],
  );
  const phone = row && normalizeWhatsapp(row.contact_whatsapp);
  if (!row || !phone) return null;
  await query("INSERT INTO contact_clicks (listing_id, channel) VALUES ($1, 'whatsapp')", [id]).catch((error) =>
    console.error("contar clic de WhatsApp", error),
  );
  const text = `¡Hola! Vi tu ${PROPERTY_NOUN[row.type] ?? "propiedad"} en ${row.zone} en AlquilasYa y me interesa: ${abs(
    `/casa/${id}`,
  )}. ¿Sigue disponible? Me gustaría saber cuándo podría visitarla.`;
  return `https://wa.me/${phone.replace(/\D/g, "")}?text=${encodeURIComponent(text)}`;
}
