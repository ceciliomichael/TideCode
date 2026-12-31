import { useEffect, useRef, useState, type RefObject } from "react";
import { loadEditorLanguage } from "../editorEngine";
import { viewerTheme } from "./viewerOptions";

type Engine = Awaited<ReturnType<typeof loadEditorLanguage>>["monaco"];

interface Viewer {
  models: readonly ReturnType<Engine["editor"]["createModel"]>[];
  dispose(): void;
}

/** Mount nearby viewers only; the engine is shared and each model is owned by its viewer. */
export function useViewerEngine(
  host: RefObject<HTMLDivElement | null>,
  requested: string,
  sources: readonly string[],
  setup: (engine: Engine, host: HTMLDivElement, language: string) => Viewer,
  releaseOffscreen = false,
) {
  const latest = useRef({ setup, requested, sources });
  const active = useRef<{ engine: Engine; viewer: Viewer } | null>(null);
  useEffect(() => {
    latest.current = { setup, requested, sources };
  }, [setup, requested, sources]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let cancelled = false;
    let started = false, generation = 0;
    let awayTimer: ReturnType<typeof setTimeout> | undefined;
    let viewer: Viewer | undefined;
    let theme: MutationObserver | undefined;
    let observer: IntersectionObserver | undefined;
    const start = () => {
      clearTimeout(awayTimer); awayTimer = undefined;
      if (started || cancelled) return;
      started = true;
      const ticket = ++generation;
      if (!releaseOffscreen) observer?.disconnect();
      setStatus("loading");
      void loadEditorLanguage(
        () => latest.current.requested,
        () => latest.current.sources,
        true,
      )
        .then(({ monaco: engine, language }) => {
          if (cancelled || ticket !== generation) return;
          engine.editor.setTheme(viewerTheme());
          viewer = latest.current.setup(engine, element, language);
          active.current = { engine, viewer };
          theme = new MutationObserver(() =>
            engine.editor.setTheme(viewerTheme()),
          );
          theme.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ["data-theme"],
          });
          setStatus("ready");
        })
        .catch(() => {
          if (!cancelled && ticket === generation) setStatus("error");
        });
    };
    const release = () => {
      awayTimer = undefined;
      if (cancelled || !started) return;
      generation++;
      started = false;
      theme?.disconnect(); theme = undefined;
      active.current = null;
      viewer?.dispose(); viewer = undefined;
      setStatus("loading");
    };
    if (typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) start();
          else if (releaseOffscreen && started && awayTimer === undefined) awayTimer = setTimeout(release, 5000);
        },
        { rootMargin: "600px" },
      );
      observer.observe(element);
    } else if (element.clientWidth > 0) {
      start();
    }
    return () => {
      cancelled = true;
      clearTimeout(awayTimer);
      observer?.disconnect();
      theme?.disconnect();
      active.current = null;
      viewer?.dispose();
    };
  }, [host, releaseOffscreen]);

  useEffect(() => {
    const mounted = active.current;
    if (status !== "ready" || !mounted) return;
    const { engine, viewer } = mounted;
    if (
      requested !== "markdown" &&
      viewer.models.every((model) => model.getLanguageId() === requested || model.getLanguageId() === "tidecode-viewer-" + requested)
    ) return;
    let current = true;
    const apply = (language: string) => {
      if (!current || active.current !== mounted) return;
      for (const model of viewer.models) {
        if (model.getLanguageId() !== language)
          engine.editor.setModelLanguage(model, language);
      }
    };
    void engine.prepareLanguage(requested, sources, true).then(apply, () => apply("plaintext"));
    return () => { current = false };
  }, [requested, status, sources]);
  return status;
}
