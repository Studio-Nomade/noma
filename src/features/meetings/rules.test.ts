import { strict as assert } from "node:assert";
import { test } from "node:test";
import {
  notesBelongTo,
  isTeamMeeting,
  isAudioFile,
  isShowPdf,
  minutesPdfName,
  vttToText,
  clientFolderName,
  formatSlot,
  isApproval,
  isCancel,
  isProcessNow,
  meetingFolderName,
  meetingTitle,
  minutesRecipients,
  minutesSubject,
  normalizeArea,
  santiagoToDate,
} from "./rules";

test("hora de Santiago → UTC (verano, UTC-3)", () => {
  assert.equal(
    santiagoToDate("2026-11-30", "11:00").toISOString(),
    "2026-11-30T14:00:00.000Z",
  );
});

test("carpeta y título siguen la convención", () => {
  const at = santiagoToDate("2026-11-30", "11:00");
  assert.equal(
    meetingFolderName(at, "Chao Deudas D2C"),
    "20261130_Chao Deudas D2C",
  );
  assert.equal(clientFolderName("Idea Consultoría"), "IDEA CONSULTORÍA");
  assert.equal(
    meetingTitle({ area: "B&D", client: "Equifax", type: "Chao Deudas D2C" }),
    "B&D - Equifax | Chao Deudas D2C",
  );
  assert.match(formatSlot(at, 30), /30 de noviembre, 11:00 a 11:30/);
});

test("áreas: reconoce códigos y nombres", () => {
  assert.equal(normalizeArea("b&d"), "B&D");
  assert.equal(normalizeArea("Web Design"), "WD");
  assert.equal(normalizeArea("Audiovisual"), "A&A");
  assert.equal(normalizeArea(""), "SN");
});

test("respuestas del hilo", () => {
  assert.ok(isApproval("ok"));
  assert.ok(isApproval("Sí, dale"));
  assert.ok(isApproval("Aprobada!"));
  assert.ok(!isApproval("ok pero a las 12"));
  assert.ok(!isApproval("cambia la hora a las 12"));
  assert.ok(isCancel("cancelar"));
  assert.ok(isCancel("Cancela la reunión"));
  assert.ok(isProcessNow("procesar ahora"));
});

test("minuta: externos en Para, equipo en Cc, sin quien envía ni operations@", () => {
  const r = minutesRecipients(
    [
      "ana@studionomade.cl",
      "operations@studionomade.cl",
      "Pablo.Ahumada@equifax.com",
      "sebastian@studionomade.cl",
    ],
    "ana@studionomade.cl",
  );
  assert.deepEqual(r, {
    to: ["pablo.ahumada@equifax.com"],
    cc: ["sebastian@studionomade.cl"],
  });
  assert.equal(
    minutesSubject({
      client: "Equifax",
      type: "Chao Deudas D2C",
      title: "x",
      startsAt: santiagoToDate("2026-11-30", "11:00"),
    }),
    "Minuta | Equifax - Chao Deudas D2C - 30-11-2026",
  );
});

test("tomar reunión ya agendada: pedido, coincidencia y destinatario", async () => {
  const {
    adoptQuery,
    titleMatchScore,
    requesterFromText,
    stripForWhom,
    parseMeetingTitle,
  } = await import("./rules");
  assert.equal(
    adoptQuery("minuta de B&D - Equifax | Chao Deudas D2C para Ana"),
    "B&D - Equifax | Chao Deudas D2C para Ana",
  );
  assert.equal(
    adoptQuery("Toma la reunión Chao Deudas de hoy"),
    "Chao Deudas de hoy",
  );
  assert.equal(adoptQuery("Agenda con Equifax el lunes a las 11"), null);
  assert.equal(
    adoptQuery("Dame la minuta de la reunión con Equifax chao deudas"),
    "Equifax chao deudas",
  );
  assert.equal(
    adoptQuery("¿Me armas la minuta de Chao Deudas D2C?"),
    "Chao Deudas D2C",
  );
  assert.equal(
    adoptQuery("Agenda una reunión para revisar la minuta de Boden"),
    null,
  );
  assert.equal(stripForWhom("Chao Deudas D2C para Ana"), "Chao Deudas D2C");
  assert.equal(
    requesterFromText(
      "minuta de Chao Deudas para Ana",
      ["sebastian@studionomade.cl", "ana@studionomade.cl"],
      "sebastian@studionomade.cl",
    ),
    "ana@studionomade.cl",
  );
  assert.ok(
    titleMatchScore("Chao Deudas D2C", "B&D - Equifax | Chao Deudas D2C") === 1,
  );
  assert.ok(titleMatchScore("chao deudas", "WD - AppsCinco | Revisión") === 0);
  assert.deepEqual(parseMeetingTitle("B&D - Equifax | Chao Deudas D2C"), {
    area: "B&D",
    client: "Equifax",
    type: "Chao Deudas D2C",
  });
});

test("audios de Slack y transcripción VTT", () => {
  assert.equal(isAudioFile({ subtype: "slack_audio" }), true);
  assert.equal(isAudioFile({ mimetype: "audio/webm" }), true);
  assert.equal(isAudioFile({ mimetype: "application/pdf" }), false);
  assert.equal(
    vttToText(
      "WEBVTT\n\n1\n00:00:00.000 --> 00:00:02.000\nCambia la fecha\n\n2\n00:00:02.000 --> 00:00:04.000\n<v Ana>de la tarea dos</v>\n",
    ),
    "Cambia la fecha de la tarea dos",
  );
});

test("pedir el PDF y su nombre", () => {
  assert.equal(isShowPdf("pdf"), true);
  assert.equal(isShowPdf("ver pdf"), true);
  assert.equal(isShowPdf("Mándame el PDF"), true);
  assert.equal(isShowPdf("cambia el pdf para que diga X"), false);
  assert.equal(
    minutesPdfName("Minuta | Equifax - Chao Deudas D2C - 30-11-2026", true),
    "Minuta - Equifax - Chao Deudas D2C - 30-11-2026 (borrador).pdf",
  );
});

test("reunión interna: todos los invitados del estudio", () => {
  assert.equal(
    isTeamMeeting([
      { email: "ana@studionomade.cl" },
      { email: "Javiera@studionomade.cl" },
    ]),
    true,
  );
  assert.equal(
    isTeamMeeting([
      { email: "ana@studionomade.cl" },
      { email: "pablo.ahumada@equifax.com" },
    ]),
    false,
  );
  assert.equal(isTeamMeeting([]), false);
});

test("notas de Gemini: solo las de la misma reunión", () => {
  const hidro =
    "WD - Hidrocinco | AppsCinco | Revisión de alarmas de Telemetría";
  assert.equal(
    notesBelongTo(
      "WD - Hidrocinco | AppsCinco | Revisión de alarmas de Telemetría: 2026/11/30 16:01 GMT-03:00 - Notas de Gemini",
      hidro,
    ),
    true,
  );
  assert.equal(
    notesBelongTo(
      "B&D - Boden | Revisión Campañas Email Marketing: 2026/11/30 16:30 GMT-03:00 - Notas de Gemini",
      hidro,
    ),
    false,
  );
});
