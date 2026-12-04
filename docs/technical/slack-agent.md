# Noma en Slack: conversación y solicitudes CFO (entrega 1A)

Código: `src/features/slack-agent/` · endpoint `POST /api/webhooks/slack/events`
(Events API de la app «Noma»). Spec: `20261111_Spec_Noma_en_Slack_Asistente_Conversacional.md`.

## Qué hace

- **Mensaje directo con Noma**, con dos niveles (`slackAgentTier`):
  - *Dirección* (`NOMA_SLACK_AGENT_EMAILS`, por defecto sebastian@ y ana@):
    Claude con herramientas de solo lectura: `resumen_del_dia`, `agenda`,
    `por_cobrar` (requieren sesión en Noma), más las del equipo.
  - *Equipo*: cualquier persona activa en `team_members` con correo del
    dominio (`NOMA_STUDIO_DOMAIN`, por defecto studionomade.cl), haya entrado
    o no a Noma. Herramientas: `tareas_asana`, `buscar_cliente`,
    `solicitudes_recientes`, `como_se_hace` (guía de procedimientos de
    `guide.ts`: entregas, horario y ENVIAR AHORA, Correo de contacto, folios,
    respuestas del cliente, qué necesita aprobación) y `derivar_a_direccion`
    (manda por DM a Dirección el resumen de lo que pide la persona; Noma no
    ejecuta nada por su cuenta).
  - Cualquier otra cuenta recibe un aviso.

  Responde en el mismo DM con el contexto de los últimos 12 mensajes. Crear
  tareas, reuniones o correos llega en la entrega 1B (aprobaciones con
  botones).
- **«[SOLICITUD]» en #general-finanzas** (`NOMA_SLACK_CFO_CHANNEL`): Claude
  extrae tipo, cliente-proyecto, descripción, monto, fecha requerida,
  comentarios y enlace, y crea la tarea en **CFO | Finanzas & Administración**
  (sección `NOMA_CFO_REQUEST_SECTION`, por defecto «2. Pagos y Compromisos
  Activos», con la fecha requerida como vencimiento). Responde en el hilo con
  el link. Reemplaza el Zap «Solicitudes y Tareas | CFO».
- Firma verificada (`SLACK_SIGNING_SECRET`), respuesta en < 3 s y proceso con
  `after()`. Los reintentos de Slack se ignoran y cada evento se procesa una
  sola vez (`slack_notify_log`, clave `slack-event:<event_id>`).
- Consumo de IA en `ai_usage` con `feature` = `slack_agent_ops` y
  `slack_cfo_request`, para medir cuánto usan los agentes antes de decidir una
  suscripción aparte (D-02).

## Puesta en marcha (una vez, después del deploy)

1. **Slack → api.slack.com/apps → Noma**
   - *OAuth & Permissions → Bot Token Scopes*: agregar `im:history`,
     `im:read`, `im:write` y `channels:history` (además de los que ya tiene).
     Reinstalar la app.
   - *App Home → Show Tabs*: activar **Messages Tab** y «Allow users to send
     Slash commands and messages from the messages tab».
   - *Event Subscriptions*: activar, Request URL
     `https://noma.studionomade.cl/api/webhooks/slack/events` (debe decir
     Verified) y en *Subscribe to bot events* agregar `message.im` y
     `message.channels`. Guardar.
2. **Vercel** (Production): `SLACK_SIGNING_SECRET` = *Basic Information → App
   Credentials → Signing Secret*. Redeploy.
3. **#general-finanzas**: invitar al bot con `/invite @Noma` (sin estar en el
   canal no recibe los mensajes).
4. **Zapier**: con la primera solicitud creada por Noma, apagar el Zap
   «Solicitudes y Tareas | CFO».
