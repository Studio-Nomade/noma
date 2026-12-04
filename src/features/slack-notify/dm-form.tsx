"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { sendSlackDirectMessages } from "./dm-actions";
import type { SlackMember } from "./slack-bot";

export function SlackDmForm({ members }: { members: SlackMember[] }) {
  const [selected, setSelected] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [pending, startTransition] = useTransition();

  function toggle(id: string, checked: boolean) {
    setSelected((prev) =>
      checked ? [...prev, id] : prev.filter((item) => item !== id),
    );
  }

  function submit() {
    startTransition(async () => {
      const result = await sendSlackDirectMessages({ userIds: selected, text });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      const { sent, failed } = result.data;
      if (failed.length) {
        toast.warning(`Enviado a ${sent}; falló para ${failed.length}.`);
      } else {
        toast.success(
          sent === 1
            ? "Mensaje enviado como Noma."
            : `${sent} mensajes enviados como Noma.`,
        );
      }
      setText("");
      setSelected([]);
    });
  }

  return (
    <div className="grid gap-6 md:grid-cols-[280px_1fr]">
      <div className="space-y-2">
        <p className="text-sm font-medium">Para</p>
        <div className="max-h-96 space-y-2 overflow-y-auto rounded-md border p-3">
          {members.map((member) => (
            <label
              key={member.id}
              className="flex cursor-pointer items-start gap-2 text-sm"
            >
              <Checkbox
                checked={selected.includes(member.id)}
                onCheckedChange={(value) => toggle(member.id, value === true)}
                className="mt-0.5"
              />
              <span>
                {member.name}
                {member.title ? (
                  <span className="text-muted-foreground block text-xs">
                    {member.title}
                  </span>
                ) : null}
              </span>
            </label>
          ))}
        </div>
      </div>
      <div className="space-y-3">
        <Label htmlFor="slack-dm-text">Mensaje</Label>
        <Textarea
          id="slack-dm-text"
          value={text}
          onChange={(event) => setText(event.target.value)}
          rows={10}
          placeholder="Lo recibe cada persona como mensaje directo de Noma. Admite formato de Slack (*negrita*, <url|texto>)."
        />
        <div className="flex items-center justify-between gap-3">
          <p className="text-muted-foreground text-xs">
            {selected.length === 0
              ? "Nadie seleccionado."
              : `${selected.length} destinatario${selected.length === 1 ? "" : "s"}.`}
          </p>
          <Button
            onClick={submit}
            disabled={pending || selected.length === 0 || !text.trim()}
          >
            <Send className="mr-2 size-4" />
            Enviar como Noma
          </Button>
        </div>
      </div>
    </div>
  );
}
