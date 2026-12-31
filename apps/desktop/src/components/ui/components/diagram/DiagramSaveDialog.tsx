"use client";

import { useId, useState } from "react";
import { Button } from "../button/Button";
import { Dialog } from "../dialog/Dialog";
import { Input } from "../input/Input";
import s from "./DiagramSaveDialog.module.css";
import type { DiagramData, DiagramKind } from "./types";
import { sanitizeImageFilename } from "./utilities/exportSvg";

export type DiagramImageFilename = string | ((diagram: DiagramData) => string);

const filenameTypes: Partial<Record<DiagramKind, string>> = {
  flowchart: "flowchart",
  dfd: "dataflow_diagram",
  class: "class_diagram",
  state: "state_diagram",
  activity: "activity_diagram",
  deployment: "deployment_diagram",
  usecase: "use_case_diagram",
  sequence: "sequence_diagram",
  er: "entity_relationship_diagram",
  mindmap: "mindmap",
};

export function timestampedImageFilename(
  kind: DiagramKind = "flowchart",
  now = new Date(),
) {
  const pad = (value: number) => String(value).padStart(2, "0");
  const date =
    String(now.getFullYear()) + pad(now.getMonth() + 1) + pad(now.getDate());
  const time =
    pad(now.getHours()) + pad(now.getMinutes()) + pad(now.getSeconds());
  const type = filenameTypes[kind] ?? kind + "_chart";
  return date + "_" + time + "_" + type + ".png";
}

export function resolveImageFilename(
  diagram: DiagramData,
  filename?: DiagramImageFilename,
) {
  const suggestion =
    typeof filename === "function" ? filename(diagram) : filename;
  return sanitizeImageFilename(
    suggestion?.trim() || timestampedImageFilename(diagram.kind),
  );
}

export interface DiagramSaveDialogProps {
  filename: string | null;
  onClose: () => void;
  onSave: (filename: string) => Promise<void>;
}

export function DiagramSaveDialog({
  filename,
  onClose,
  onSave,
}: DiagramSaveDialogProps) {
  const id = useId();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  function close() {
    setName("");
    setError(false);
    onClose();
  }

  async function save() {
    if (!filename || busy) return;
    setBusy(true);
    setError(false);
    try {
      await onSave(name.trim() || filename);
      close();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      title="Save image"
      open={filename !== null}
      busy={busy}
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
      className={s.dialog}
      actions={
        <>
          <Button variant="ghost" disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form={id} disabled={busy}>
            {busy ? "Saving…" : "Save image"}
          </Button>
        </>
      }
    >
      <form
        id={id}
        className={s.form}
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <label htmlFor={id + "-filename"}>File name</label>
        <Input
          id={id + "-filename"}
          value={name}
          onValueChange={setName}
          placeholder={filename ?? ""}
          autoComplete="off"
          spellCheck={false}
          autoFocus
          disabled={busy}
          maxLength={124}
        />
        {error && (
          <p role="alert" className={s.error}>
            Unable to save image. Try again.
          </p>
        )}
      </form>
    </Dialog>
  );
}
