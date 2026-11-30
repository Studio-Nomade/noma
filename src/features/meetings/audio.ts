import "server-only";

import {
  downloadBotFile,
  getBotFileInfo,
  type SlackFileInfo,
} from "@/features/slack-notify/slack-bot";
import { isAudioFile, vttToText } from "./rules";

/**
 * Ajustes por audio en #noma-reuniones: se usa la transcripción que Slack hace
 * de los clips; si no está (o no llega a tiempo), se transcribe el audio con
 * OpenAI cuando hay OPENAI_API_KEY. null → no se pudo.
 */
export async function transcribeSlackAudio(
  file: SlackFileInfo,
): Promise<string | null> {
  let info = file;
  for (let i = 0; i < 6; i++) {
    info = await getBotFileInfo(file.id).catch(() => info);
    const t = info.transcription;
    if (t?.status === "complete") {
      if (t.preview?.content && !t.preview.has_more) {
        return t.preview.content.trim();
      }
      if (info.vtt) {
        const vtt = await downloadBotFile(info.vtt).catch(() => null);
        const text = vtt ? vttToText(vtt.toString("utf8")) : "";
        if (text) return text;
      }
      break;
    }
    if (t?.status && t.status !== "processing") break;
    await new Promise((r) => setTimeout(r, 5_000));
  }
  return transcribeWithOpenAi(info);
}

async function transcribeWithOpenAi(
  file: SlackFileInfo,
): Promise<string | null> {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  const url = file.url_private_download ?? file.url_private;
  if (!apiKey || !url || !isAudioFile(file)) return null;
  const audio = await downloadBotFile(url);
  const form = new FormData();
  form.append(
    "file",
    new Blob([new Uint8Array(audio)], {
      type: file.mimetype ?? "audio/mp4",
    }),
    file.name ?? "audio.m4a",
  );
  form.append(
    "model",
    process.env.MEETINGS_TRANSCRIBE_MODEL?.trim() || "gpt-4o-transcribe",
  );
  form.append("language", "es");
  const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
    method: "POST",
    headers: { authorization: `Bearer ${apiKey}` },
    body: form,
    signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok) {
    console.error(
      "[meetings:audio]",
      res.status,
      (await res.text().catch(() => "")).slice(0, 200),
    );
    return null;
  }
  const json = (await res.json()) as { text?: string };
  return json.text?.trim() || null;
}
