# Reuniones por Slack (#noma-reuniones)

Un hilo del canal es una reunión. Solo las personas de `NOMA_SLACK_AGENT_EMAILS`
(por ahora Sebastián y Ana) pueden pedirlas.

## Flujo

1. **Pedido.** Mensaje nuevo en el canal («Agenda con Equifax el lunes 11:00,
   Chao Deudas D2C, con manuel.gutierrez1@equifax.com y Pablo Ahumada»). Claude
   lo convierte en una propuesta: título `ÁREA - Cliente | Tipo`, fecha y hora
   (America/Santiago), duración (30 min por defecto), invitados y agenda. Los
   nombres sin correo se buscan en `client_contacts` y `team_members`; si no hay
   un único resultado, la propuesta lo avisa. Quien pide siempre va invitado.
2. **Ajustes y aprobación.** En el hilo: cualquier ajuste («a las 12», «suma a
   Cata») rehace la propuesta; `ok` la agenda; `cancelar` la descarta.
3. **Agendar.** El evento se crea con Meet desde la casilla de operaciones
   (`NOMA_REQUESTS_MAILBOX`), que es la organizadora: así las notas de Gemini
   quedan en su Drive. Se crea la carpeta
   `05_Reuniones y Minutas/ÁREA/CLIENTE/AAAAMMDD_Tipo` en la unidad Operations.
   Ya agendada, un ajuste en el hilo queda como «cambio propuesto» y se aplica
   con `ok` (Google avisa a los invitados); `cancelar` cancela el evento.
4. **Notas y minuta** (cron `studio-meetings`, cada 15 min en horario hábil, o
   `procesar` en el hilo). Terminada la reunión, busca las notas de Gemini
   (adjuntas al evento o por título en el Drive de operations@), las mueve a la
   carpeta (o deja una copia si no puede moverlas) y arma la minuta con Claude.
   La publica en un **mensaje nuevo del canal** que etiqueta a quien pidió la
   reunión, con el **PDF borrador** en su hilo (el hilo original solo recibe un
   aviso). No se crea ningún Google Doc: el PDF se genera con
   `@react-pdf/renderer` (`minutes-pdf.tsx`) en el formato único del estudio.
5. **Ajustes.** En el hilo de la minuta, cualquier mensaje escrito o **audio**
   la ajusta y Noma sube un PDF nuevo. Los audios usan la transcripción de
   Slack; si no está disponible, se transcriben con OpenAI (`OPENAI_API_KEY`,
   modelo `MEETINGS_TRANSCRIBE_MODEL`, por defecto `gpt-4o-transcribe`). `pdf`
   vuelve a subir el PDF actual.
6. **Aprobar.** `aprobar` deja un **borrador** en el Gmail de quien pidió la
   reunión: externos en Para, equipo en Cc, asunto
   `Minuta | Cliente - Tipo - DD-MM-AAAA`, resumen con el plan de acción en el
   cuerpo y el PDF final adjunto. El PDF final queda también en la carpeta de la
   reunión. Nada se envía solo.

**Reuniones internas** (todos los invitados son `@studionomade.cl`, p. ej.
«Studio Nomade | Planning Semanal» de los lunes): si las organiza operations@,
el cron las toma solas al terminar, sin pedido en el canal. La minuta llega como
mensaje nuevo que etiqueta a Sebastián y Ana; al `aprobar`, Noma la **envía
desde operations@ a todos los asistentes** (no deja borrador) con el PDF
adjunto, y una sola vez.

Las notas internas de la minuta (observaciones sobre personas, riesgos) se
muestran en Slack y nunca van al PDF ni al correo.

## Configuración

| Variable                       | Para qué                                      | Por defecto                 |
| ------------------------------ | --------------------------------------------- | --------------------------- |
| `NOMA_SLACK_MEETINGS_CHANNEL`  | ID del canal                                  | #noma-reuniones             |
| `NOMA_MEETINGS_DRIVE_ID`       | Unidad compartida Operations                  | Operations & Governance     |
| `NOMA_MEETINGS_ROOT_FOLDER`    | Carpeta `05_Reuniones y Minutas`              | la de 04_OPERATIONS         |
| `CRON_STUDIO_MEETINGS_ENABLED` | Enciende el cron                              | apagado                     |
| `OPENAI_API_KEY`               | Transcribir audios sin transcripción de Slack | sin clave: se pide escribir |
| `MEETINGS_TRANSCRIBE_MODEL`    | Modelo de transcripción                       | gpt-4o-transcribe           |

Requisitos:

- La app Noma está en el canal (evento `message.groups`, permisos
  `groups:history`, `files:write` para subir el PDF y `files:read` para leer
  los audios).
- operations@ entró a `/login?mailbox=requests` (scope `drive`) y es
  Administradora de contenido de la unidad Operations.
- Quien aprueba minutas tiene el scope `gmail.compose`: tras este cambio, cada
  persona entra una vez a «Mis conexiones › Reconectar Google».

Tabla: `studio_meetings` (migración 0071).

## Reuniones agendadas por fuera del canal

Un mensaje nuevo en el canal como `minuta de B&D - Equifax | Chao Deudas D2C`
(también «toma la reunión …» o «procesa la reunión …») busca el evento en el
calendario de operations@ (últimos 7 días y próximas 24 h), lo sigue en ese
hilo y, si ya terminó, procesa las notas al tiro. Agregar «para Ana» deja el
borrador de la minuta en el correo de esa persona; si no, en el de quien
escribe. Solo sirve para reuniones que organiza operations@.

El PDF sigue el formato único del estudio: cabecera con folio, ficha (fecha,
horario, modalidad), asistentes por empresa, resumen, plan de acción en tabla,
acuerdos, temas, cifras, próximos pasos, próxima reunión y cierre.
