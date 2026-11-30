import { z } from "zod";

/**
 * Minuta de una reunión del estudio (Claude, salida estructurada) y su HTML
 * para el Google Doc y el correo. Módulo puro.
 */

export const studioMinutesSchema = z.object({
  resumen: z
    .string()
    .describe(
      "3 a 6 líneas con lo esencial, en español de Chile, tono cordial.",
    ),
  resumen_breve: z
    .string()
    .default("")
    .describe(
      "1 o 2 oraciones para el cuerpo del correo: objetivo de la reunión y resultado.",
    ),
  asistentes: z.array(z.string()).default([]).describe("Nombre (empresa)"),
  temas: z
    .array(z.object({ titulo: z.string(), detalle: z.string() }))
    .default([]),
  acuerdos: z.array(z.string()).default([]),
  tareas: z
    .array(
      z.object({
        tarea: z.string(),
        responsable: z.string().describe("Persona o «Studio Nomade» / cliente"),
        fecha: z.string().nullable().describe("DD-MM-AAAA o null"),
      }),
    )
    .default([]),
  proximos_pasos: z.array(z.string()).default([]),
  proxima_reunion: z.string().nullable().default(null),
  cifras_dichas: z
    .array(z.string())
    .default([])
    .describe("Cifras mencionadas, tal como se dijeron."),
  notas_internas: z
    .array(z.string())
    .default([])
    .describe(
      "Solo para el equipo (riesgos, tensiones, observaciones sobre personas). Nunca van al cliente.",
    ),
});

export type StudioMinutes = z.infer<typeof studioMinutesSchema>;

export const STUDIO_MINUTES_PROMPT = `Eres el asistente de operaciones de Studio Nomade (estudio de diseño y desarrollo en Chile). Recibes las notas y la transcripción de Gemini de una reunión y redactas la minuta que el estudio enviará a los asistentes.

Reglas:
- Español de Chile, claro y profesional. Nada inventado: solo lo que está en las notas.
- Acuerdos y tareas concretos, con responsable y fecha solo si se dijeron (si no, fecha null).
- Las cifras mencionadas van en «cifras_dichas» tal como se dijeron; se marcan «dicho en la reunión».
- Observaciones sobre personas, tensiones o temas sensibles van SOLO en «notas_internas», nunca en el resto.
- «tareas» es el plan de acción: cada tarea parte con un verbo, es verificable y tiene responsable; ordénalas por fecha y prioridad.
- Si se pide un ajuste a una minuta existente, devuelve la minuta completa con el ajuste aplicado.`;

function esc(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * HTML de la minuta (sin notas internas) en el formato único del estudio:
 * cabecera, ficha, plan de acción en tabla, acuerdos, temas, cifras, próxima
 * reunión y cierre. Se convierte a Google Doc y de ahí sale el PDF.
 */
export function renderStudioMinutes(input: {
  title: string;
  dateLabel: string;
  data: StudioMinutes;
  signature: string;
  client?: string | null;
  meetingType?: string | null;
  areaLabel?: string | null;
  folio?: string | null;
}): { html: string; text: string } {
  const { data } = input;
  const F = "font-family:Inter,Arial,sans-serif;";
  const lab = (t: string) =>
    `<span style="${F}font-size:7pt;letter-spacing:1.5px;color:#8a8a8a;">${esc(t.toUpperCase())}</span>`;
  const h = (t: string, sub: string) =>
    `<p style="${F}margin:18pt 0 4pt 0;border-top:1px solid #e3e3de;padding-top:8pt;"><span style="font-size:11pt;font-weight:600;color:#555555;">${esc(t)}</span> <span style="font-size:8pt;color:#9a9a9a;">${esc(sub)}</span></p>`;
  const bullets = (items: string[]) =>
    items.length
      ? items
          .map(
            (i) =>
              `<p style="${F}font-size:9.5pt;margin:0 0 4pt 0;color:#2b2b2b;"><span style="color:#b0b0b0;">— </span>${esc(i)}</p>`,
          )
          .join("")
      : `<p style="${F}font-size:9.5pt;color:#8a8a8a;">—</p>`;
  const td = (c: string, extra = "") =>
    `<td style="${F}font-size:9pt;padding:5pt 6pt;border-bottom:1px solid #e3e3de;vertical-align:top;${extra}">${c}</td>`;
  const th = (c: string) =>
    `<th style="${F}font-size:7pt;letter-spacing:1px;color:#8a8a8a;text-align:left;padding:0 6pt 4pt 6pt;border-bottom:1px solid #000000;">${esc(c.toUpperCase())}</th>`;
  const plan = data.tareas.length
    ? `<table style="width:100%;border-collapse:collapse;"><tr>${th("#")}${th("Tarea")}${th("Responsable")}${th("Fecha")}</tr>${data.tareas
        .map(
          (t, i) =>
            `<tr>${td(String(i + 1).padStart(2, "0"), "color:#b0b0b0;font-size:12pt;width:24pt;")}${td(`<b style="color:#000000;">${esc(t.tarea)}</b>`)}${td(esc(t.responsable), "color:#555555;")}${td(esc(t.fecha ?? "—"), "color:#555555;white-space:nowrap;")}</tr>`,
        )
        .join("")}</table>`
    : `<p style="${F}font-size:9.5pt;color:#8a8a8a;">Sin tareas definidas.</p>`;
  const cifras = data.cifras_dichas.map((c) => `${c} · dicho en la reunión`);
  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body style="${F}color:#2b2b2b;">
<table style="width:100%;border-collapse:collapse;"><tr>
<td style="${F}font-size:10pt;letter-spacing:2px;padding-bottom:6pt;border-bottom:1px solid #000000;">STUDIO <b>NOMADE</b></td>
<td style="${F}font-size:8pt;color:#555555;text-align:right;padding-bottom:6pt;border-bottom:1px solid #000000;">${esc(input.folio ?? "MINUTA")}</td>
</tr></table>
<p style="${F}font-size:28pt;font-weight:200;letter-spacing:3px;color:#000000;margin:18pt 0 6pt 0;">MINUTA</p>
<p style="${F}font-size:15pt;font-weight:600;color:#000000;margin:0;">${esc(input.meetingType ?? input.title)}</p>
<p style="${F}font-size:10pt;color:#666666;margin:2pt 0 12pt 0;">${esc([input.client, input.areaLabel].filter(Boolean).join(" · ") || input.title)}</p>
<table style="width:100%;border-collapse:collapse;background:#F2F2ED;"><tr>
<td style="${F}padding:8pt 10pt;">${lab("Fecha")}<br><b style="font-size:9.5pt;color:#000000;">${esc(input.dateLabel)}</b></td>
<td style="${F}padding:8pt 10pt;">${lab("Redacta")}<br><b style="font-size:9.5pt;color:#000000;">${esc(input.signature)}</b></td>
</tr></table>
${data.asistentes.length ? `<p style="${F}font-size:9.5pt;margin:10pt 0 0 0;">${lab("Asistentes")}<br>${esc(data.asistentes.join(" · "))}</p>` : ""}
${h("Resumen", "La reunión en breve")}<p style="${F}font-size:9.5pt;margin:0;">${esc(data.resumen)}</p>
${h("Plan de acción", "Qué, quién y cuándo")}${plan}
${h("Acuerdos", "Lo que quedó definido")}${bullets(data.acuerdos)}
${data.temas.length ? h("Temas tratados", "Detalle") + data.temas.map((t) => `<p style="${F}font-size:9.5pt;margin:0 0 5pt 0;"><b style="color:#000000;">${esc(t.titulo)}.</b> ${esc(t.detalle)}</p>`).join("") : ""}
${cifras.length ? h("Cifras", "Mencionadas en la reunión") + bullets(cifras) : ""}
${data.proximos_pasos.length ? h("Próximos pasos", "Seguimiento") + bullets(data.proximos_pasos) : ""}
${data.proxima_reunion ? `${h("Próxima reunión", "Seguimiento")}<table style="width:100%;border-collapse:collapse;"><tr><td style="${F}background:#000000;color:#ffffff;padding:8pt 10pt;font-size:10.5pt;font-weight:600;">${esc(data.proxima_reunion)}</td></tr></table>` : ""}
<p style="${F}font-size:8pt;color:#666666;margin-top:18pt;border-top:1px solid #000000;padding-top:6pt;">Studio Nomade · <b style="color:#000000;">Santiago | Madrid | Lisboa</b> · studionomade.cl</p>
<p style="${F}font-size:7.5pt;color:#8a8a8a;">Minuta elaborada a partir de las notas de la reunión. Si algo no refleja lo conversado, respóndenos el correo y la corregimos.</p>
</body></html>`;
  const tareas = data.tareas.map(
    (t) => `${t.tarea} — ${t.responsable}${t.fecha ? ` · ${t.fecha}` : ""}`,
  );
  const lines = (title: string, items: string[]) =>
    items.length ? ["", `${title}:`, ...items.map((i) => `- ${i}`)] : [];
  const text = [
    `Minuta · ${input.title}`,
    input.dateLabel,
    "",
    data.resumen,
    ...lines("Plan de acción", tareas),
    ...lines("Acuerdos", data.acuerdos),
    ...(data.proxima_reunion
      ? ["", `Próxima reunión: ${data.proxima_reunion}`]
      : []),
    "",
    "Studio Nomade · Santiago | Madrid | Lisboa",
  ].join("\n");
  return { html, text };
}

/** Resumen corto para Slack (mrkdwn). */
export function minutesSlackPreview(data: StudioMinutes): string {
  const bullets = (items: string[], max = 5) =>
    items
      .slice(0, max)
      .map((i) => `• ${i}`)
      .join("\n");
  return [
    data.resumen,
    data.acuerdos.length ? `\n*Acuerdos*\n${bullets(data.acuerdos)}` : "",
    data.tareas.length
      ? `\n*Tareas*\n${bullets(
          data.tareas.map(
            (t) =>
              `${t.tarea} — ${t.responsable}${t.fecha ? ` · ${t.fecha}` : ""}`,
          ),
        )}`
      : "",
    data.notas_internas.length
      ? `\n*Solo interno (no va al cliente)*\n${bullets(data.notas_internas, 3)}`
      : "",
  ]
    .filter(Boolean)
    .join("\n");
}
