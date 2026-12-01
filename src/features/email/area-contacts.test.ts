import assert from "node:assert/strict";
import test from "node:test";
import { formatAreaContact, parseAreaContacts } from "./area-contacts";

test("modelo B: un correo solo", () => {
  assert.deepEqual(parseAreaContacts(" Ana@Cliente.cl "), [
    { name: null, email: "ana@cliente.cl" },
  ]);
});

test("modelo B: varios contactos con y sin nombre", () => {
  assert.deepEqual(
    parseAreaContacts(
      'Ana Pérez <ana@cliente.cl>, pedro@cliente.cl;\n"Luis Soto" <luis@otro.cl>',
    ),
    [
      { name: "Ana Pérez", email: "ana@cliente.cl" },
      { name: null, email: "pedro@cliente.cl" },
      { name: "Luis Soto", email: "luis@otro.cl" },
    ],
  );
});

test("modelo B: descarta inválidos y repetidos", () => {
  assert.deepEqual(
    parseAreaContacts("sin correo, ana@cliente.cl, ANA@cliente.cl, x@y"),
    [{ name: null, email: "ana@cliente.cl" }],
  );
  assert.deepEqual(parseAreaContacts(null), []);
});

test("modelo B: formato para mostrar", () => {
  assert.equal(
    formatAreaContact({ name: "Ana Pérez", email: "ana@cliente.cl" }),
    "Ana Pérez <ana@cliente.cl>",
  );
  assert.equal(
    formatAreaContact({ name: null, email: "ana@cliente.cl" }),
    "ana@cliente.cl",
  );
});
