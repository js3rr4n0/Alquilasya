import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fichaCompleta, fichaFaltantes } from "../lib/fichaCompleta";
import { normalizeWhatsapp, pricePerM2, unusualPricePerM2 } from "../lib/listingRules";
import { legacyFloors, newListing, photos } from "./__fixtures__/listing";
import { finalizeListing, listingInput, retiredMessage } from "./listingInput";

const errors = (r: ReturnType<typeof listingInput.safeParse>) =>
  r.success ? [] : r.error.issues.map((i) => i.message);

describe("1 · área opcional y renta mensual", () => {
  it("un anuncio nuevo sin área publica sin problema (y el área queda vacía)", () => {
    const r = listingInput.safeParse(newListing());
    assert.ok(r.success, errors(r).join(" | "));
    assert.equal(r.data.area ?? null, null);
  });

  it("acepta área vacía explícita (null)", () => {
    assert.ok(listingInput.safeParse(newListing({ area: null })).success);
  });

  it("acepta cualquier área positiva, sin mínimo (ej. 3 m²)", () => {
    assert.ok(listingInput.safeParse(newListing({ area: 3 })).success);
  });

  it("rechaza área cero o negativa", () => {
    assert.equal(listingInput.safeParse(newListing({ area: 0 })).success, false);
    assert.equal(listingInput.safeParse(newListing({ area: -5 })).success, false);
  });

  it("rechaza renta mensual menor de $50 con mensaje en español", () => {
    const r = listingInput.safeParse(newListing({ prices: { mes: 49 } }));
    assert.equal(r.success, false);
    assert.ok(errors(r).some((m) => m.includes("entre $50 y $15,000")), errors(r).join(" | "));
  });

  it("rechaza renta mensual mayor de $15,000", () => {
    assert.equal(listingInput.safeParse(newListing({ prices: { anio: 15001 } })).success, false);
  });

  it("acepta los extremos $50 y $15,000", () => {
    assert.ok(listingInput.safeParse(newListing({ prices: { mes: 50 } })).success);
    assert.ok(listingInput.safeParse(newListing({ prices: { seis: 15000 } })).success);
  });

  it("precio por m² alto solo avisa (no es error del servidor)", () => {
    // $2,478 por 14 m² = $177/m²: aviso en el formulario, pero el servidor lo acepta.
    assert.equal(unusualPricePerM2({ mes: 2478 }, 14), true);
    assert.ok(listingInput.safeParse(newListing({ prices: { mes: 2478 }, area: 14 })).success);
    assert.equal(unusualPricePerM2({ mes: 450 }, 90), false);
    assert.equal(pricePerM2({ mes: 450 }, null), null);
  });

  it("acepta el tipo Habitación", () => {
    assert.ok(listingInput.safeParse(newListing({ type: "Habitación" })).success);
  });
});

describe("2 · fotos obligatorias y fin del plano", () => {
  const parse = (over: Record<string, unknown> = {}) => listingInput.parse(newListing(over));

  it("un anuncio nuevo necesita al menos 4 fotos", () => {
    assert.throws(() => finalizeListing(parse({ photos: photos(3) }), null), /al menos 4 fotos de la propiedad \(llevas 3\)/);
    assert.doesNotThrow(() => finalizeListing(parse({ photos: photos(4) }), null));
  });

  it("la primera foto es la portada", () => {
    const out = finalizeListing(parse({ photos: photos(5) }), null);
    assert.equal(out.cover, photos(5)[0]);
  });

  it("un anuncio nuevo no puede crear plano aunque lo envíe", () => {
    const out = finalizeListing(parse({ floors: legacyFloors }), null);
    assert.deepEqual(out.floors, []);
  });

  it("un anuncio viejo con plano lo conserva al editarse, sin exigirle 4 fotos", () => {
    const previous = { floors: legacyFloors, cover: `${photos(1)[0]}` };
    const out = finalizeListing(parse({ photos: [] }), previous);
    assert.deepEqual(out.floors, legacyFloors);
    assert.equal(out.cover, previous.cover);
  });

  it("al editar un anuncio viejo no se le puede cambiar el plano", () => {
    const changed = [{ ...legacyFloors[0], rooms: [{ ...legacyFloors[0].rooms[0], id: "nuevo", name: "Cuarto nuevo" }] }];
    const out = finalizeListing(parse({ photos: [], floors: changed }), { floors: legacyFloors });
    assert.deepEqual(out.floors, legacyFloors);
  });
});

describe("2 · insignia «Ficha completa»", () => {
  const full = {
    requisitos: { solvenciaPnc: true, antecedentes: false, constanciaSalarial: true, fiador: false },
    cuota: { tipo: "aparte" as const, monto: 25 },
    cisterna: true,
    parqueos: 1,
  };
  it("se gana con requisitos, cuota, cisterna, parqueos y área", () => {
    assert.equal(fichaCompleta(full, 80), true);
  });
  it("«No» también cuenta como respuesta", () => {
    assert.equal(fichaCompleta({ ...full, cisterna: false, parqueos: 0 }, 80), true);
  });
  it("sin área no se gana", () => {
    assert.equal(fichaCompleta(full, null), false);
    assert.deepEqual(fichaFaltantes(full, null), ["el área en m²"]);
  });
  it("con un requisito sin responder no se gana", () => {
    assert.equal(fichaCompleta({ ...full, requisitos: { ...full.requisitos, fiador: undefined } }, 80), false);
  });
  it("un anuncio viejo sin información extra no la tiene", () => {
    assert.equal(fichaCompleta(undefined, 120), false);
  });
});

describe("3 · WhatsApp de El Salvador", () => {
  it("acepta 8 dígitos con o sin +503 y los guarda con formato", () => {
    assert.equal(normalizeWhatsapp("71234567"), "+503 7123 4567");
    assert.equal(normalizeWhatsapp("+503 7123-4567"), "+503 7123 4567");
    assert.equal(normalizeWhatsapp("503 2234 5678"), "+503 2234 5678");
    assert.equal(normalizeWhatsapp("6123 4567"), "+503 6123 4567");
  });

  it("rechaza números que no son de El Salvador o están incompletos", () => {
    for (const bad of ["1234567", "81234567", "+1 305 555 1234", "7123456", "712345678"]) {
      assert.equal(normalizeWhatsapp(bad), null, bad);
    }
  });

  it("Zod devuelve el número normalizado y error en español si no sirve", () => {
    const ok = listingInput.parse(newListing({ contact: { name: "Marta", whatsapp: "7123-4567", email: "", showWhatsapp: true } }));
    assert.equal(ok.contact.whatsapp, "+503 7123 4567");
    assert.equal(ok.contact.showWhatsapp, true);
    const bad = listingInput.safeParse(newListing({ contact: { name: "Marta", whatsapp: "12345", email: "" } }));
    assert.equal(bad.success, false);
    assert.ok(errors(bad).some((m) => m.includes("WhatsApp de El Salvador")));
  });

  it("el botón viene apagado si no se pide", () => {
    assert.equal(listingInput.parse(newListing()).contact.showWhatsapp, false);
  });
});

describe("4 · plazos y condiciones", () => {
  const parse = (over: Record<string, unknown> = {}) => listingInput.parse(newListing(over));
  const cond = (key: string, status: string, value: string) =>
    newListing().conditions.map((c) => (c.key === key ? { key, status, value } : c));

  it("un anuncio nuevo no puede ofrecer 1 día ni 1 semana", () => {
    assert.throws(() => finalizeListing(parse({ prices: { mes: 400, dia: 30 } }), null), new RegExp(retiredMessage));
    assert.throws(() => finalizeListing(parse({ prices: { semana: 150 } }), null), /ya no están disponibles/);
  });

  it("plazos permitidos para nuevos: 1 mes, 6 meses y 1 año", () => {
    const out = finalizeListing(parse({ prices: { mes: 400, seis: 380, anio: 350 } }), null);
    assert.deepEqual(out.prices, { mes: 400, seis: 380, anio: 350 });
  });

  it("anuncio viejo con «1 día» y plano: al editarse conserva ambos", () => {
    const previous = {
      floors: legacyFloors,
      prices: { dia: 35, mes: 500 },
      conditions: newListing().conditions as never,
    };
    // El formulario reenvía el plazo viejo; aunque llegue con otro precio, se conserva el guardado.
    const out = finalizeListing(parse({ photos: [], prices: { dia: 99, mes: 520 } }), previous);
    assert.deepEqual(out.floors, legacyFloors);
    assert.equal(out.prices.dia, 35);
    assert.equal(out.prices.mes, 520);
  });

  it("anuncio viejo con «1 semana»: si el formulario no lo reenvía, igual se conserva", () => {
    const out = finalizeListing(parse({ photos: photos(4), prices: { mes: 450 } }), { prices: { semana: 120, mes: 450 } });
    assert.equal(out.prices.semana, 120);
  });

  it("un anuncio viejo no puede agregar un plazo corto que no tenía", () => {
    assert.throws(() => finalizeListing(parse({ prices: { mes: 450, dia: 30 } }), { prices: { mes: 450 } }), /ya no están disponibles/);
  });

  it("condiciones: solo opciones cerradas (mascotas: Solo gatos sí; texto libre no)", () => {
    assert.doesNotThrow(() => finalizeListing(parse({ conditions: cond("mascotas", "parcial", "Solo gatos") }), null));
    assert.throws(
      () => finalizeListing(parse({ conditions: cond("mascotas", "parcial", "Con condiciones") }), null),
      /Elige una de las opciones para «Mascotas»/,
    );
  });

  it("niños solo Sí o No", () => {
    assert.throws(() => finalizeListing(parse({ conditions: cond("ninos", "parcial", "Con supervisión") }), null));
    assert.doesNotThrow(() => finalizeListing(parse({ conditions: cond("ninos", "no", "No") }), null));
  });

  it("horas de silencio: un horario o «No aplica»", () => {
    assert.doesNotThrow(() => finalizeListing(parse({ conditions: cond("silencio", "parcial", "22:00 a 07:00") }), null));
    assert.doesNotThrow(() => finalizeListing(parse({ conditions: cond("silencio", "si", "No aplica") }), null));
    assert.throws(() => finalizeListing(parse({ conditions: cond("silencio", "si", "Sí") }), null));
    assert.throws(() => finalizeListing(parse({ conditions: cond("silencio", "parcial", "de noche") }), null));
  });

  it("una condición vieja con texto libre se conserva si no se toca", () => {
    const old = cond("mascotas", "parcial", "Con condiciones");
    const out = finalizeListing(parse({ conditions: old }), { conditions: old as never });
    assert.equal(out.conditions.find((c) => c.key === "mascotas")?.value, "Con condiciones");
  });

  it("ascensor: obligatorio en apartamentos nuevos y se descarta en casas", () => {
    assert.throws(() => finalizeListing(parse({ type: "Apartamento" }), null), /ascensor/);
    const withLift = [...newListing().conditions, { key: "ascensor", status: "si", value: "Sí" }];
    assert.doesNotThrow(() => finalizeListing(parse({ type: "Apartamento", conditions: withLift }), null));
    const house = finalizeListing(parse({ type: "Casa", conditions: withLift }), null);
    assert.equal(house.conditions.some((c) => c.key === "ascensor"), false);
  });

  it("información extra opcional: acepta todo vacío o completo, y valida la cuota", () => {
    assert.ok(listingInput.safeParse(newListing({ extra: {} })).success);
    assert.ok(
      listingInput.safeParse(
        newListing({
          extra: {
            requisitos: { solvenciaPnc: true, antecedentes: true, constanciaSalarial: false, fiador: false },
            cuota: { tipo: "aparte", monto: 20 },
            cisterna: true,
            parqueos: 2,
          },
        }),
      ).success,
    );
    assert.equal(listingInput.safeParse(newListing({ extra: { cuota: { tipo: "aparte", monto: 0 } } })).success, false);
  });
});
