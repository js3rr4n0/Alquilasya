import { NextResponse } from "next/server";
import { hasDatabase } from "@/lib/db";
import { rateLimited, tooMany } from "@/server/http";
import { whatsappLink } from "@/server/listings";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/**
 * «Escribir por WhatsApp»: devuelve el enlace wa.me con el mensaje listo y cuenta el
 * clic. No pide cuenta. El número solo sale aquí, al hacer clic, nunca en el HTML.
 */
export async function POST(request: Request, { params }: Context) {
  if (rateLimited(request, "whatsapp", 20)) return tooMany();
  if (!hasDatabase()) return NextResponse.json({ error: "Servicio no disponible." }, { status: 503 });
  const { id } = await params;
  try {
    const url = await whatsappLink(decodeURIComponent(id).slice(0, 120));
    return url
      ? NextResponse.json({ url }, { headers: { "Cache-Control": "no-store" } })
      : NextResponse.json({ error: "Este anuncio no tiene WhatsApp disponible." }, { status: 404 });
  } catch (error) {
    console.error("POST whatsapp", error);
    return NextResponse.json({ error: "No pudimos abrir WhatsApp. Intenta de nuevo." }, { status: 500 });
  }
}
