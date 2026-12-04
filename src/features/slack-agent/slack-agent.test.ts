import { strict as assert } from "node:assert";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import {
  cleanSlackText,
  isCfoRequest,
  slackAgentEmails,
  slackAgentTier,
} from "./config";
import { GUIDE_TOPICS, findGuideTopics } from "./guide";
import { verifySlackSignature } from "./signature";

test("verifica la firma de Slack y rechaza las viejas", () => {
  const secret = "s3cr3t";
  const ts = "1795000000";
  const body = "payload=1";
  const sig =
    "v0=" +
    createHmac("sha256", secret).update(`v0:${ts}:${body}`).digest("hex");
  const now = 1795000000 * 1000;
  assert.equal(
    verifySlackSignature({
      signingSecret: secret,
      timestamp: ts,
      signature: sig,
      body,
      now,
    }),
    true,
  );
  assert.equal(
    verifySlackSignature({
      signingSecret: secret,
      timestamp: ts,
      signature: sig,
      body: "x",
      now,
    }),
    false,
  );
  assert.equal(
    verifySlackSignature({
      signingSecret: secret,
      timestamp: ts,
      signature: sig,
      body,
      now: now + 600_000,
    }),
    false,
  );
  assert.equal(
    verifySlackSignature({
      signingSecret: undefined,
      timestamp: ts,
      signature: sig,
      body,
      now,
    }),
    false,
  );
});

test("solicitud CFO, limpieza de texto y usuarios autorizados", () => {
  assert.equal(isCfoRequest("[SOLICITUD] pagar dominio"), true);
  assert.equal(isCfoRequest("  [solicitud]\nTipo: Pago"), true);
  assert.equal(isCfoRequest("hola [SOLICITUD]"), false);
  assert.equal(
    cleanSlackText("<@U123> mira <https://x.cl|el link> &amp; listo"),
    "mira el link (https://x.cl) & listo",
  );
  assert.deepEqual(slackAgentEmails({}), [
    "sebastian@studionomade.cl",
    "ana@studionomade.cl",
  ]);
});

test("nivel de acceso: Dirección, Equipo activo, nadie más", () => {
  const env = {
    NOMA_SLACK_AGENT_EMAILS: "jefa@acme.cl",
    NOMA_STUDIO_DOMAIN: "acme.cl",
  };
  assert.equal(slackAgentTier("Jefa@acme.cl", false, env), "direccion");
  assert.equal(slackAgentTier("dis@acme.cl", true, env), "equipo");
  assert.equal(slackAgentTier("dis@acme.cl", false, env), null);
  assert.equal(slackAgentTier("ext@otro.cl", true, env), null);
});

test("guía de procedimientos: busca por tema y cae a todo", () => {
  const entrega = findGuideTopics("cómo mando una entrega con canva");
  assert.equal(entrega[0].id, "entrega");
  assert.equal(findGuideTopics("zzz").length, GUIDE_TOPICS.length);
  assert.equal(findGuideTopics(undefined).length, GUIDE_TOPICS.length);
});
