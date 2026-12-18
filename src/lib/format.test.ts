import assert from "node:assert/strict";
import { test } from "node:test";
import { money } from "./format";

test("money usa coma de miles y punto decimal", () => {
  assert.equal(money(2478), "$2,478");
  assert.equal(money(15000), "$15,000");
  assert.equal(money(450), "$450");
  assert.equal(money(12.5, 2), "$12.50");
  assert.equal(money(1234567), "$1,234,567");
});
