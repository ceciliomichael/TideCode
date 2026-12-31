import type {
  editor as MonacoEditor,
  IDisposable,
  IPosition,
} from "monaco-editor";
import s from "../CodeEditor.module.css";

/** Keep Monaco's accessible announcement, but render our own visual feedback. */
export function attachReadOnlyFeedback(
  editor: MonacoEditor.IStandaloneCodeEditor,
  preference: typeof MonacoEditor.ContentWidgetPositionPreference,
): IDisposable {
  const node = document.createElement("div");
  node.className = s.feedback;
  node.dataset.readOnlyFeedback = "";
  node.setAttribute("aria-hidden", "true");
  node.textContent = "This editor is read-only.";
  let position: IPosition | null = null;
  let visible = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const widget: MonacoEditor.IContentWidget = {
    getId: () => "softsurface.readOnlyFeedback",
    getDomNode: () => node,
    getPosition: () =>
      position
        ? {
            position,
            preference: [preference.ABOVE, preference.BELOW],
          }
        : null,
    suppressMouseDown: true,
  };
  function dismiss() {
    clearTimeout(timer);
    if (visible) editor.removeContentWidget(widget);
    visible = false;
    position = null;
  }
  function show() {
    position = editor.getPosition();
    if (!position) return;
    clearTimeout(timer);
    if (visible) {
      editor.layoutContentWidget(widget);
    } else {
      editor.addContentWidget(widget);
      visible = true;
    }
    timer = setTimeout(dismiss, 2200);
  }
  const subscriptions = [
    editor.onDidAttemptReadOnlyEdit(show),
    editor.onDidChangeCursorPosition(dismiss),
    editor.onDidBlurEditorText(dismiss),
    editor.onDidChangeModel(dismiss),
    editor.onDidChangeModelContent(dismiss),
    editor.onDidScrollChange(dismiss),
    editor.onDidChangeConfiguration(() => {
      if (!editor.getRawOptions().readOnly) dismiss();
    }),
    editor.onKeyDown((event) => {
      if (event.browserEvent.key === "Escape") dismiss();
    }),
  ];
  return {
    dispose() {
      dismiss();
      for (const subscription of subscriptions) subscription.dispose();
    },
  };
}
