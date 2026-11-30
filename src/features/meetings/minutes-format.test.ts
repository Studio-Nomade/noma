import { strict as assert } from "node:assert";
import { test } from "node:test";
import { cleanCifra, groupAttendees, splitOrg } from "./minutes-format";

test("asistentes agrupados por empresa, el estudio al final", () => {
  assert.deepEqual(splitOrg("Pablo Ahumada (Equifax)"), {
    name: "Pablo Ahumada",
    org: "Equifax",
  });
  assert.deepEqual(
    groupAttendees([
      "Ana Sanhueza (Studio Nomade)",
      "Pablo Ahumada (Equifax)",
      "Manuel Gutierrez (Equifax)",
    ]),
    [
      { org: "Equifax", names: ["Pablo Ahumada", "Manuel Gutierrez"] },
      { org: "Studio Nomade", names: ["Ana Sanhueza"] },
    ],
  );
});

test("la marca «dicho en la reunión» no se duplica", () => {
  assert.equal(
    cleanCifra("10 de diciembre: lanzamiento (dicho en la reunión)"),
    "10 de diciembre: lanzamiento",
  );
  assert.equal(
    cleanCifra("4 landing pages · dicho en la reunión"),
    "4 landing pages",
  );
  assert.equal(cleanCifra("31 % de apertura"), "31 % de apertura");
});
