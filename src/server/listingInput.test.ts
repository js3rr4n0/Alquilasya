import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { pricePerM2, unusualPricePerM2 } from "../lib/listingRules";
import { newListing } from "./__fixtures__/listing";
import { listingInput } from "./listingInput";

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
