"use client";

import {
  createContext,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { IconButton } from "../button/Button";
import { Arrow } from "../../utilities/Arrow";
import { Tooltip } from "../tooltip/Tooltip";
import styles from "./DiagramGallery.module.css";
import type { DiagramImageFilename } from "./DiagramSaveDialog";
import type { DiagramData, DiagramLayout, DiagramTextMetrics } from "./types";

export interface GalleryDiagram {
  id: string;
  model: DiagramData;
  layout?: DiagramLayout;
  metrics: DiagramTextMetrics;
  title: string;
  imageFilename?: DiagramImageFilename;
}

interface RegisteredDiagram extends GalleryDiagram {
  element: HTMLDivElement;
}

interface GalleryRegistry {
  entries: readonly RegisteredDiagram[];
  imageFilename?: DiagramImageFilename;
  register: (entry: RegisteredDiagram) => () => void;
}

const GalleryContext = createContext<GalleryRegistry | null>(null);

export interface DiagramGalleryProps {
  children: ReactNode;
  /** Suggested filename for descendants that do not supply their own override. */
  imageFilename?: DiagramImageFilename;
}

/** Opt-in document-order navigation for valid descendant diagrams and charts. */
export function DiagramGallery({
  children,
  imageFilename,
}: DiagramGalleryProps) {
  const [entries, setEntries] = useState<RegisteredDiagram[]>([]);
  const register = useCallback((entry: RegisteredDiagram) => {
    setEntries((current) => {
      const next = current.filter((item) => item.id !== entry.id);
      next.push(entry);
      return next.sort((a, b) => {
        const position = a.element.compareDocumentPosition(b.element);
        if (position & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
        if (position & Node.DOCUMENT_POSITION_PRECEDING) return 1;
        return 0;
      });
    });
    return () => {
      setEntries((current) => current.filter((item) => item !== entry));
    };
  }, []);
  const value = useMemo(
    () => ({ entries, register, imageFilename }),
    [entries, register, imageFilename],
  );

  return (
    <GalleryContext.Provider value={value}>{children}</GalleryContext.Provider>
  );
}

export function useDiagramGallery(
  entry: GalleryDiagram | null,
  root: RefObject<HTMLDivElement | null>,
) {
  const gallery = useContext(GalleryContext);
  const register = gallery?.register;

  useEffect(() => {
    if (entry && root.current && register) {
      return register({ ...entry, element: root.current });
    }
  }, [entry, root, register]);

  return gallery;
}

export interface DiagramGalleryNavigationProps {
  entries: readonly Pick<GalleryDiagram, "id" | "title">[];
  itemLabel?: string;
  activeId: string;
  onSelect: (id: string) => void;
}

export function DiagramGalleryNavigation({
  entries,
  itemLabel = "diagram",
  activeId,
  onSelect,
}: DiagramGalleryNavigationProps) {
  const navigation = useRef<HTMLElement>(null);
  const index = entries.findIndex((entry) => entry.id === activeId);
  if (entries.length < 2 || index < 0) return null;

  const previous = entries[index - 1];
  const next = entries[index + 1];

  function select(direction: -1 | 1) {
    const target = index + direction;
    const entry = entries[target];
    if (!entry) return;
    // A focused arrow becomes disabled at the edge. Keep focus in the pager.
    const focused = navigation.current?.ownerDocument.activeElement;
    const disabledAtTarget =
      target === 0
        ? "ArrowLeft"
        : target === entries.length - 1
          ? "ArrowRight"
          : undefined;
    if (
      disabledAtTarget &&
      focused?.getAttribute("aria-keyshortcuts") === disabledAtTarget &&
      navigation.current?.contains(focused)
    ) {
      navigation.current.focus({ preventScroll: true });
    }
    onSelect(entry.id);
  }

  return (
    <nav
      ref={navigation}
      className={styles.navigation}
      aria-label={
        itemLabel === "diagram"
          ? "Diagram navigation"
          : `${itemLabel} navigation`
      }
      data-diagram-gallery-navigation=""
      tabIndex={-1}
      onKeyDown={(event) => {
        if (
          event.defaultPrevented ||
          event.altKey ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey ||
          (event.key !== "ArrowLeft" && event.key !== "ArrowRight")
        )
          return;
        event.preventDefault();
        event.stopPropagation();
        select(event.key === "ArrowLeft" ? -1 : 1);
      }}
    >
      <Tooltip content={`Previous ${itemLabel} (←)`} side="top">
        <IconButton
          className={styles.previous}
          variant="ghost"
          size="sm"
          label={`Previous ${itemLabel}`}
          aria-keyshortcuts="ArrowLeft"
          disabled={!previous}
          onClick={() => select(-1)}
        >
          <Arrow direction="left" />
        </IconButton>
      </Tooltip>
      <output
        className={styles.position}
        aria-live="polite"
        aria-atomic="true"
        aria-label={`${itemLabel === "diagram" ? "Diagram" : itemLabel} ${index + 1} of ${entries.length}: ${entries[index].title}`}
      >
        {index + 1} / {entries.length}
      </output>
      <Tooltip content={`Next ${itemLabel} (→)`} side="top">
        <IconButton
          className={styles.next}
          variant="ghost"
          size="sm"
          label={`Next ${itemLabel}`}
          aria-keyshortcuts="ArrowRight"
          disabled={!next}
          onClick={() => select(1)}
        >
          <Arrow direction="right" />
        </IconButton>
      </Tooltip>
    </nav>
  );
}
