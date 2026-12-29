import { useEffect, useState } from "react";
import { CloseIcon } from "../../utilities/CloseIcon";
import type { ElementProps } from "../../utilities/types";
import { Button, IconButton } from "../button/Button";
import { DropdownMenu } from "../dropdown-menu/DropdownMenu";
import { Tooltip } from "../tooltip/Tooltip";
import { useMergedRef } from "../../utilities/useMergedRef";
import { useToolbarDrag } from "./viewer/useToolbarDrag";
import s from "./Diagram.module.css";
export interface DiagramToolbarProps extends ElementProps<"div", "children"> {
  /** The measured zoom; undefined until the viewport is ready. */
  zoom: number | undefined;
  onZoomChange: (zoom: number) => void;
  onFit: () => void;
  onExport?: () => void | Promise<void>;
  onSave?: () => void | Promise<void>;
  onClose?: () => void;
  /** Enable the move handle when hosted in the expanded diagram viewer. */
  movable?: boolean;
  onExpand?: () => void;
  onSource?: () => void;
  showingSource?: boolean;
  disabled?: boolean;
}
export function DiagramToolbar({
  zoom,
  onZoomChange,
  onFit,
  onExport,
  onSave,
  onClose,
  movable = false,
  onExpand,
  onSource,
  showingSource,
  disabled,
  ref,
  ...props
}: DiagramToolbarProps) {
  const drag = useToolbarDrag(movable);
  const mergedRef = useMergedRef(drag.toolbar, ref);
  const [copyStatus, setCopyStatus] = useState<
    "idle" | "copying" | "copied" | "error"
  >("idle");
  useEffect(() => {
    if (copyStatus !== "copied" && copyStatus !== "error") return;
    const timeout = window.setTimeout(() => setCopyStatus("idle"), 1500);
    return () => window.clearTimeout(timeout);
  }, [copyStatus]);
  const [saveStatus, setSaveStatus] = useState<
    "idle" | "saving" | "saved" | "error"
  >("idle");
  const saveLabel =
    saveStatus === "saving"
      ? "Saving image"
      : saveStatus === "saved"
        ? "Save image again"
        : saveStatus === "error"
          ? "Save unavailable; retry"
          : "Save image";
  const exporting = copyStatus === "copying" || saveStatus === "saving";
  const copyLabel =
    copyStatus === "copied"
      ? "Image copied"
      : copyStatus === "error"
        ? "Copy unavailable"
        : copyStatus === "copying"
          ? "Copying image"
          : "Copy as image";
  async function copyImage() {
    setCopyStatus("copying");
    try {
      await onExport?.();
      setCopyStatus("copied");
    } catch {
      setCopyStatus("error");
    }
  }
  async function saveImage() {
    try {
      const pending = onSave?.();
      if (pending) {
        setSaveStatus("saving");
        await pending;
        setSaveStatus("saved");
      } else {
        setSaveStatus("idle");
      }
    } catch {
      setSaveStatus("error");
    }
  }
  return (
    <div
      {...props}
      ref={mergedRef}
      className={[s.toolbar, props.className].filter(Boolean).join(" ")}
    >
      {movable && (
        <Tooltip content="Move toolbar" disabled={drag.dragging}>
          <IconButton
            label="Move toolbar"
            aria-description="Drag to move, or use arrow keys."
            data-diagram-toolbar-grip=""
            data-dragging={drag.dragging || undefined}
            className={s.toolbarGrip}
            size="sm"
            variant="ghost"
            onPointerDown={drag.onPointerDown}
            onPointerMove={drag.onPointerMove}
            onPointerUp={drag.onPointerEnd}
            onPointerCancel={drag.onPointerEnd}
            onLostPointerCapture={drag.onPointerEnd}
            onKeyDown={drag.onKeyDown}
          >
            <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
              {[5, 11].map((x) =>
                [3, 8, 13].map((y) => (
                  <circle key={x + ":" + y} cx={x} cy={y} r="1.3" />
                )),
              )}
            </svg>
          </IconButton>
        </Tooltip>
      )}
      {onSource && (
        <Button variant="ghost" size="sm" onClick={onSource}>
          {showingSource ? "Diagram" : "Source"}
        </Button>
      )}
      <Tooltip content="Zoom out">
        <IconButton
          label="Zoom out"
          className={s.viewerAction}
          size="sm"
          variant="ghost"
          disabled={disabled || zoom === undefined || zoom <= 0.25}
          onClick={() => {
            if (zoom !== undefined) onZoomChange(Math.max(0.25, zoom - 0.25));
          }}
        >
          <svg
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="var(--ss-stroke-width, 1.5px)"
            aria-hidden="true"
          >
            <path d="M3 8h10" />
          </svg>
        </IconButton>
      </Tooltip>
      <span className={s.zoomValue} data-diagram-zoom="" aria-live="polite">
        {zoom === undefined ? null : Math.round(zoom * 100) + "%"}
      </span>
      <Tooltip content="Zoom in">
        <IconButton
          label="Zoom in"
          className={s.viewerAction}
          size="sm"
          variant="ghost"
          disabled={disabled || zoom === undefined || zoom >= 3}
          onClick={() => {
            if (zoom !== undefined) onZoomChange(Math.min(3, zoom + 0.25));
          }}
        >
          <svg
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="var(--ss-stroke-width, 1.5px)"
            aria-hidden="true"
          >
            <path d="M3 8h10M8 3v10" />
          </svg>
        </IconButton>
      </Tooltip>
      <span className={s.inlineActions}>
        <Tooltip content="Fit and center">
          <IconButton
            label="Fit and center"
            className={s.viewerAction}
            size="sm"
            variant="ghost"
            disabled={disabled}
            onClick={onFit}
          >
            <svg
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="var(--ss-stroke-width, 1.5px)"
              aria-hidden="true"
            >
              <path d="M2 6V2h4m4 0h4v4m0 4v4h-4m-4 0H2v-4" />
              <rect x="5" y="5" width="6" height="6" rx="1" />
            </svg>
          </IconButton>
        </Tooltip>
        {onExport && <Tooltip
          content={copyLabel}
          feedback={copyStatus === "copied" || copyStatus === "error"}
          onDismiss={() => {
            if (copyStatus !== "copying") setCopyStatus("idle");
          }}
        >
          <IconButton
            label={copyLabel}
            className={s.viewerAction}
            size="sm"
            variant="ghost"
            disabled={disabled || exporting}
            onClick={copyImage}
          >
            <svg
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="var(--ss-stroke-width, 1.5px)"
              aria-hidden="true"
            >
              {copyStatus === "copied" ? (
                <path
                  d="m3 8 3 3 7-7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ) : (
                <>
                  <rect x="5" y="5" width="9" height="9" rx="1.5" />
                  <path
                    d="M11 3H4a2 2 0 0 0-2 2v6M5 11l3-3 3 3 1.5-1.5L14 11"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </>
              )}
            </svg>
          </IconButton>
        </Tooltip>}
        {onSave && (
          <Tooltip content={saveLabel}>
            <IconButton
              label={saveLabel}
              className={s.viewerAction}
              size="sm"
              variant="ghost"
              disabled={disabled || exporting}
              onClick={saveImage}
            >
              <svg
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="var(--ss-stroke-width, 1.5px)"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M8 2v8m-3-3 3 3 3-3M2 11v2a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-2" />
              </svg>
            </IconButton>
          </Tooltip>
        )}
      </span>
      <DropdownMenu
        className={s.overflowActions}
        label="More diagram actions"
        iconOnly
        align="end"
        disabled={disabled}
        triggerProps={{ size: "sm", variant: "ghost" }}
        triggerContent={
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {[5, 12, 19].map((x) => <circle key={x} cx={x} cy="12" r="1" />)}
          </svg>
        }
        items={[
          { id: "fit", label: "Fit and center", onSelect: onFit },
          ...(onExport ? [{ id: "copy", label: copyLabel, onSelect: copyImage, disabled: exporting }] : []),
          ...(onSave ? [{ id: "save", label: saveLabel, onSelect: saveImage, disabled: exporting }] : []),
        ]}
      />
      {onExpand && (
        <Tooltip content="Expand diagram">
          <IconButton
            label="Expand diagram"
            className={s.viewerAction}
            size="sm"
            variant="ghost"
            disabled={disabled}
            onClick={onExpand}
          >
            <svg
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="var(--ss-stroke-width, 1.5px)"
              aria-hidden="true"
            >
              <path d="M2 6V2h4m4 0h4v4m0 4v4h-4m-4 0H2v-4M2 2l4 4m8-4-4 4M2 14l4-4m8 4-4-4" />
            </svg>
          </IconButton>
        </Tooltip>
      )}
      {onClose && (
        <div className={s.closeAction}>
          <Tooltip content="Close expanded diagram">
            <IconButton
              label="Close dialog"
              size="sm"
              variant="ghost"
              onClick={onClose}
            >
              <CloseIcon />
            </IconButton>
          </Tooltip>
        </div>
      )}
    </div>
  );
}
