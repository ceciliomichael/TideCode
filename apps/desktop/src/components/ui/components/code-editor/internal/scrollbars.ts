import type { editor as MonacoEditor } from "monaco-editor";
import {
  hasScrollOverflow,
  notifyScrollAdapter,
  overlayScrollbarAttribute,
  registerScrollAdapter,
} from "../../overlay-scrollbars/internal/scrollAdapter";

/** Monaco owns the virtual scroll position; the shared manager owns its paint. */
export function attachEditorScrollbars(
  editor: MonacoEditor.IStandaloneCodeEditor,
  host: HTMLElement,
  isVisible = () => true,
  trackHost = host,
  fitContentViewer = false,
) {
  const unregister = registerScrollAdapter(host, {
    trackElement: trackHost,
    read(axis) {
      const layout = editor.getLayoutInfo();
      if (!isVisible() || editor.getDomNode()?.hasAttribute("inert")) {
        return { viewport: 0, content: 0, position: 0 };
      }
      // In side-by-side diffs the modified pane starts partway across the
      // fractional outer viewer; its horizontal track must start there.
      let offset = 0;
      if (axis === "horizontal" && trackHost !== host) {
        const bounds = trackHost.getBoundingClientRect();
        const scale = bounds.width / (parseFloat(getComputedStyle(trackHost).width) || trackHost.clientWidth || bounds.width || 1);
        if (scale) offset = (host.getBoundingClientRect().left - bounds.left) / scale;
      }
      return axis === "vertical"
        ? {
            viewport: layout.height,
            content: editor.getScrollHeight(),
            position: editor.getScrollTop(),
          }
        : {
            viewport: layout.contentWidth,
            content: editor.getScrollWidth(),
            position: editor.getScrollLeft(),
            insetStart: layout.contentLeft + offset,
          };
    },
    write(axis, position) {
      if (axis === "vertical") editor.setScrollTop(position);
      else editor.setScrollLeft(position);
    },
  });
  const root = document.documentElement;
  let shared: boolean | undefined;
  function sync() {
    const enabled = root.hasAttribute(overlayScrollbarAttribute);
    if (enabled === shared) return;
    shared = enabled;
    const scrollbarSize = parseFloat(getComputedStyle(host).getPropertyValue("--ss-scrollbar-size")) || 4;
    editor.updateOptions({
      scrollbar: {
        vertical: enabled ? "hidden" : "auto",
        horizontal: enabled ? "hidden" : "auto",
        verticalScrollbarSize: enabled ? 0 : scrollbarSize,
        horizontalScrollbarSize: enabled ? 0 : scrollbarSize,
      },
    });
    notifyScrollAdapter(host);
  }
  const observer = new MutationObserver(sync);
  observer.observe(root, {
    attributes: true,
    attributeFilter: [overlayScrollbarAttribute],
  });
  // Fitting read-only viewers must not scroll on an axis whose thumb is
  // intentionally omitted. A one-pixel mismatch can otherwise swallow a
  // wheel tick and move the code instead of its containing conversation.
  function scrollRanges() {
    const layout = editor.getLayoutInfo();
    return {
      vertical: hasScrollOverflow(layout.height, editor.getScrollHeight()),
      horizontal: hasScrollOverflow(layout.contentWidth, editor.getScrollWidth()),
    };
  }
  function pinFittingAxes() {
    if (!fitContentViewer || !isVisible() || editor.getLayoutInfo().height <= 0) return;
    const ranges = scrollRanges();
    const position: MonacoEditor.INewScrollPosition = {};
    if (!ranges.vertical && editor.getScrollTop() !== 0) position.scrollTop = 0;
    if (!ranges.horizontal && editor.getScrollLeft() !== 0) position.scrollLeft = 0;
    if (position.scrollTop !== undefined || position.scrollLeft !== undefined)
      editor.setScrollPosition(position);
  }
  // Decide before Monaco's bubbling wheel listener runs. Turning its handler
  // off on the fitting axis leaves the original event (including its default
  // browser scrolling) available to the outer scroller. Real overflow stays
  // under Monaco's usual wheel and trackpad handling.
  function onWheel(event: WheelEvent) {
    const { deltaX, deltaY, shiftKey } = event;
    if (!deltaX && !deltaY) return;
    const vertical = Math.abs(deltaY) >= Math.abs(deltaX);
    const horizontal = !vertical || (shiftKey && !navigator.userAgent.includes("Macintosh"));
    const ranges = scrollRanges();
    const handleMouseWheel = isVisible() && (horizontal ? ranges.horizontal : ranges.vertical);
    if ((editor.getRawOptions().scrollbar?.handleMouseWheel ?? true) !== handleMouseWheel) {
      editor.updateOptions({ scrollbar: { handleMouseWheel } });
    }
  }
  if (fitContentViewer) host.addEventListener("wheel", onWheel, { capture: true, passive: true });
  function handleScrollChange() {
    pinFittingAxes();
    notifyScrollAdapter(host);
  }
  const scroll = editor.onDidScrollChange(handleScrollChange);
  const layout = editor.onDidLayoutChange(handleScrollChange);
  sync();
  return {
    dispose() {
      observer.disconnect();
      if (fitContentViewer) host.removeEventListener("wheel", onWheel, true);
      scroll.dispose();
      layout.dispose();
      unregister();
    },
  };
}
