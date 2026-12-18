import { NextResponse } from "next/server";
import { refreshPublicPages } from "@/server/http";
import { adminAction, adminActionInput, adminListQuery, adminLog, listForAdmin } from "@/server/adminListings";
import { InputError } from "@/server/listingInput";
import { endpoint } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Anuncios para el admin: todos (publicados, despublicados y borrados), con búsqueda
 * y filtro por estado. A quien no es admin se le responde 404 (como si no existiera).
 */
export const GET = endpoint({
  scope: "admin-anuncios",
  max: 120,
  need: "admin",
  run: async ({ request }) => {
    const params = Object.fromEntries(new URL(request.url).searchParams);
    const { q, estado } = adminListQuery.parse(params);
    const [listings, log] = await Promise.all([listForAdmin(q, estado), adminLog()]);
    return { listings, log };
  },
});

/** Despublicar, borrar, restaurar o borrar definitivamente. Solo admins. */
export const POST = endpoint({
  scope: "admin-anuncios-accion",
  max: 60,
  need: "admin",
  schema: adminActionInput,
  run: async ({ user, input }) => {
    try {
      const result = await adminAction(user!.email, input);
      if (result.changed) refreshPublicPages();
      return result;
    } catch (error) {
      if (error instanceof InputError) return NextResponse.json({ error: error.message }, { status: 400 });
      throw error;
    }
  },
});
