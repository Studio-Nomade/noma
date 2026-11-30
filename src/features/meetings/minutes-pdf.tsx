import {
  Document,
  Font,
  Page,
  StyleSheet,
  Text,
  View,
  renderToBuffer,
} from "@react-pdf/renderer";
import { pdfAssetPath } from "@/features/proposals/templates/assets";
import {
  cleanCifra,
  groupAttendees,
  isStudioOrg,
  splitOrg,
  type StudioMinutes,
} from "./minutes-format";

/**
 * PDF de la minuta en el formato único del estudio (A4): cabecera con folio,
 * «MINUTA», ficha (fecha, horario, modalidad), asistentes por empresa y
 * secciones con título a la izquierda. Nunca incluye las notas internas.
 */
export type MinutesPdfInput = {
  data: StudioMinutes;
  meetingType: string;
  client: string;
  areaLabel?: string | null;
  folio: string;
  /** «Lun 30-11-2026». */
  date: string;
  /** «11:00 – 11:30». */
  time: string;
  /** «Google Meet» o «Presencial». */
  modality: string;
};

Font.registerHyphenationCallback((word) => [word]);
Font.register({
  family: "Poppins",
  fonts: [
    { src: pdfAssetPath("/assets/fonts/poppins-light.ttf"), fontWeight: 300 },
    {
      src: pdfAssetPath("/assets/fonts/poppins-regular.ttf"),
      fontWeight: 400,
    },
  ],
});
Font.register({
  family: "Montserrat",
  fonts: [
    {
      src: pdfAssetPath("/assets/fonts/montserrat-semibold.ttf"),
      fontWeight: 600,
    },
    {
      src: pdfAssetPath("/assets/fonts/montserrat-bold.ttf"),
      fontWeight: 700,
    },
  ],
});

const INK = "#000000";
const TEXT = "#2b2b2b";
const MUTE = "#8a8a8a";
const SOFT = "#9a9a9a";
const RULE = "#e3e3de";
const SAND = "#F2F2ED";

const s = StyleSheet.create({
  page: {
    paddingTop: 48,
    paddingBottom: 56,
    paddingHorizontal: 51,
    fontFamily: "Poppins",
    fontWeight: 300,
    fontSize: 8.8,
    lineHeight: 1.5,
    color: TEXT,
  },
  top: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
    paddingBottom: 7,
    borderBottomWidth: 0.8,
    borderBottomColor: INK,
  },
  brand: { fontSize: 9, letterSpacing: 1.2, color: INK },
  brandBold: { fontFamily: "Montserrat", fontWeight: 700 },
  folio: { fontSize: 7.2, color: "#555555", letterSpacing: 0.5 },
  hero: { paddingTop: 20, paddingBottom: 14 },
  kind: { fontSize: 28, letterSpacing: 2.4, color: INK, lineHeight: 1 },
  h1: {
    fontFamily: "Montserrat",
    fontWeight: 600,
    fontSize: 14,
    color: INK,
    marginTop: 10,
  },
  sub: { fontSize: 9, color: "#666666", marginTop: 1 },
  lab: { fontSize: 6.4, letterSpacing: 1.1, color: MUTE },
  ficha: {
    flexDirection: "row",
    backgroundColor: SAND,
    borderRadius: 4,
    paddingVertical: 9,
    paddingHorizontal: 11,
    marginBottom: 16,
  },
  fichaCell: { flex: 1, paddingRight: 8 },
  fichaVal: { fontSize: 8.6, color: INK, fontWeight: 400, marginTop: 1 },
  asist: { flexDirection: "row", marginBottom: 16 },
  asistCol: { flex: 1, paddingRight: 12 },
  asistName: { marginTop: 2 },
  section: {
    flexDirection: "row",
    borderTopWidth: 0.6,
    borderTopColor: RULE,
    paddingVertical: 11,
  },
  sectionHead: { width: 88, paddingRight: 10 },
  h2: {
    fontFamily: "Montserrat",
    fontWeight: 600,
    fontSize: 9.6,
    color: "#555555",
    lineHeight: 1.25,
  },
  h2small: { fontSize: 7.4, color: SOFT, marginTop: 2 },
  body: { flex: 1 },
  th: {
    flexDirection: "row",
    borderBottomWidth: 0.8,
    borderBottomColor: INK,
    paddingBottom: 4,
  },
  thText: { fontSize: 6.4, letterSpacing: 1, color: MUTE },
  tr: {
    flexDirection: "row",
    borderBottomWidth: 0.6,
    borderBottomColor: RULE,
    paddingVertical: 6,
  },
  colN: { width: 20 },
  colT: { flex: 1, paddingRight: 8 },
  colR: { width: 118, paddingRight: 6 },
  colF: { width: 52 },
  num: { fontSize: 11, color: "#b0b0b0", lineHeight: 1.1 },
  task: { color: INK, fontWeight: 400 },
  resp: { color: "#555555" },
  tag: {
    alignSelf: "flex-start",
    marginTop: 2,
    fontSize: 5.8,
    letterSpacing: 0.6,
    lineHeight: 1,
    paddingHorizontal: 4,
    paddingTop: 2,
    paddingBottom: 1.4,
    borderWidth: 0.6,
    borderRadius: 6,
  },
  dashRow: { flexDirection: "row", marginBottom: 4 },
  dash: { width: 13, color: "#b0b0b0" },
  dashText: { flex: 1 },
  tema: { marginBottom: 6 },
  temaTitle: { color: INK, fontWeight: 400 },
  cifra: { color: INK },
  cifraTag: { fontSize: 6.6, color: MUTE, letterSpacing: 0.4 },
  next: {
    backgroundColor: INK,
    borderRadius: 4,
    paddingVertical: 9,
    paddingHorizontal: 11,
  },
  nextLab: { fontSize: 6.4, letterSpacing: 1.1, color: SOFT },
  nextWhen: {
    fontFamily: "Montserrat",
    fontWeight: 600,
    fontSize: 10,
    color: "#ffffff",
    marginTop: 2,
  },
  cierre: {
    marginTop: 14,
    paddingTop: 9,
    borderTopWidth: 0.8,
    borderTopColor: INK,
    flexDirection: "row",
    justifyContent: "space-between",
    fontSize: 7.2,
    color: "#666666",
  },
  cierreBold: { color: INK, fontWeight: 400 },
  nota: { fontSize: 6.8, color: MUTE, marginTop: 6 },
});

function Section({
  title,
  sub,
  children,
}: {
  title: string;
  sub: string;
  children: React.ReactNode;
}) {
  return (
    <View style={s.section}>
      <View style={s.sectionHead} minPresenceAhead={40}>
        <Text style={s.h2}>{title}</Text>
        <Text style={s.h2small}>{sub}</Text>
      </View>
      <View style={s.body}>{children}</View>
    </View>
  );
}

function Dashes({
  items,
  cifras = false,
}: {
  items: string[];
  cifras?: boolean;
}) {
  return (
    <View>
      {items.map((item, i) => (
        <View key={i} style={s.dashRow} wrap={false}>
          <Text style={s.dash}>—</Text>
          {cifras ? (
            <Text style={[s.dashText, s.cifra]}>
              {cleanCifra(item)}
              <Text style={s.cifraTag}> · DICHO EN LA REUNIÓN</Text>
            </Text>
          ) : (
            <Text style={s.dashText}>{item}</Text>
          )}
        </View>
      ))}
    </View>
  );
}

function OrgTag({ org }: { org: string | null }) {
  if (!org) return null;
  const studio = isStudioOrg(org);
  return (
    <Text
      style={[
        s.tag,
        studio
          ? { borderColor: INK, color: INK }
          : { borderColor: SOFT, color: "#666666" },
      ]}
    >
      {(studio ? "Nomade" : org).toUpperCase()}
    </Text>
  );
}

function MinutesPdf({ input }: { input: MinutesPdfInput }) {
  const { data } = input;
  const groups = groupAttendees(data.asistentes);
  return (
    <Document
      title={`Minuta | ${input.client} - ${input.meetingType}`}
      author="Studio Nomade"
    >
      <Page size="A4" style={s.page}>
        <View style={s.top} fixed>
          <Text style={s.brand}>
            STUDIO <Text style={s.brandBold}>NOMADE</Text>
          </Text>
          <Text style={s.folio}>{input.folio}</Text>
        </View>

        <View style={s.hero}>
          <Text style={s.kind}>MINUTA</Text>
          <Text style={s.h1}>{input.meetingType}</Text>
          <Text style={s.sub}>
            {[input.client, input.areaLabel].filter(Boolean).join(" · ")}
          </Text>
        </View>

        <View style={s.ficha}>
          {[
            ["FECHA", input.date],
            ["HORARIO", input.time],
            ["MODALIDAD", input.modality],
          ].map(([label, value]) => (
            <View key={label} style={s.fichaCell}>
              <Text style={s.lab}>{label}</Text>
              <Text style={s.fichaVal}>{value}</Text>
            </View>
          ))}
        </View>

        {groups.length > 0 && (
          <View style={s.asist}>
            {groups.map((g) => (
              <View key={g.org} style={s.asistCol}>
                <Text style={s.lab}>{g.org.toUpperCase()}</Text>
                {g.names.map((n) => (
                  <Text key={n} style={s.asistName}>
                    {n}
                  </Text>
                ))}
              </View>
            ))}
          </View>
        )}

        <Section title="Resumen" sub="La reunión en breve">
          <Text>{data.resumen}</Text>
        </Section>

        {data.tareas.length > 0 && (
          <Section title="Plan de acción" sub="Qué, quién y cuándo">
            <View style={s.th} fixed={false}>
              <Text style={[s.thText, s.colN]} />
              <Text style={[s.thText, s.colT]}>TAREA</Text>
              <Text style={[s.thText, s.colR]}>RESPONSABLE</Text>
              <Text style={[s.thText, s.colF]}>FECHA</Text>
            </View>
            {data.tareas.map((t, i) => {
              const r = splitOrg(t.responsable);
              return (
                <View key={i} style={s.tr} wrap={false}>
                  <Text style={[s.num, s.colN]}>
                    {String(i + 1).padStart(2, "0")}
                  </Text>
                  <Text style={[s.task, s.colT]}>{t.tarea}</Text>
                  <View style={s.colR}>
                    <Text style={s.resp}>{r.name}</Text>
                    <OrgTag org={r.org} />
                  </View>
                  <Text style={[s.resp, s.colF]}>{t.fecha ?? "—"}</Text>
                </View>
              );
            })}
          </Section>
        )}

        {data.acuerdos.length > 0 && (
          <Section title="Acuerdos" sub="Lo que quedó definido">
            <Dashes items={data.acuerdos} />
          </Section>
        )}

        {data.temas.length > 0 && (
          <Section title="Temas tratados" sub="Detalle">
            {data.temas.map((t, i) => (
              <Text key={i} style={s.tema}>
                <Text style={s.temaTitle}>{t.titulo.replace(/\.$/, "")}.</Text>{" "}
                {t.detalle}
              </Text>
            ))}
          </Section>
        )}

        {data.cifras_dichas.length > 0 && (
          <Section title="Cifras" sub="Mencionadas en la reunión">
            <Dashes items={data.cifras_dichas} cifras />
          </Section>
        )}

        {data.proximos_pasos.length > 0 && (
          <Section title="Próximos pasos" sub="Seguimiento">
            <Dashes items={data.proximos_pasos} />
          </Section>
        )}

        {data.proxima_reunion && (
          <Section title="Próxima reunión" sub="Seguimiento">
            <View style={s.next} wrap={false}>
              <Text style={s.nextLab}>PRÓXIMA REUNIÓN</Text>
              <Text style={s.nextWhen}>{data.proxima_reunion}</Text>
            </View>
          </Section>
        )}

        <View wrap={false}>
          <View style={s.cierre}>
            <Text>
              Studio Nomade ·{" "}
              <Text style={s.cierreBold}>Santiago | Madrid | Lisboa</Text>
            </Text>
            <Text>studionomade.cl · operations@studionomade.cl</Text>
          </View>
          <Text style={s.nota}>
            Minuta elaborada a partir de las notas de la reunión. Si algo no
            refleja lo conversado, respóndenos el correo y la corregimos.
          </Text>
        </View>
      </Page>
    </Document>
  );
}

export function renderMinutesPdf(input: MinutesPdfInput): Promise<Buffer> {
  return renderToBuffer(<MinutesPdf input={input} />);
}
