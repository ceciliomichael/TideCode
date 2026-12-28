"use client";
import {
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type ReactNode,
  type Ref,
} from "react";
import type { ElementProps } from "../../utilities/types";
import { cx } from "../../utilities/classes";
import s from "./FileExplorer.module.css";

export interface FileExplorerNode {
  id: string;
  label: string;
  icon?: ReactNode;
  children?: FileExplorerNode[];
  /** A non-button inline editor at this position in the tree. */
  renderInline?: (depth: number) => ReactNode;
}
export type FileExplorerRowProps = Pick<
  ComponentPropsWithoutRef<"button">,
  | "className"
  | "draggable"
  | "onContextMenu"
  | "onDragStart"
  | "onDragEnd"
  | "onDragOver"
  | "onDragLeave"
  | "onDrop"
  | "onKeyDown"
  | "onClick"
>;

export interface FileExplorerHandle {
  /** Reveal a loaded node, mounting it first when outside the virtual viewport. */
  reveal: (id: string, focus?: boolean) => boolean;
}
export interface FileExplorerProps extends ElementProps<"div", "children"> {
  nodes: FileExplorerNode[];
  /** Opt in to windowing large trees; use the actual CSS row height in pixels. */
  virtualRowHeight?: number;
  navigationRef?: Ref<FileExplorerHandle>;
  expanded: readonly string[];
  selected?: string;
  /** Multi-selection is independent of the focused row; only the cursor is kept mounted. */
  selectedIds?: ReadonlySet<string>;
  onToggleFolder: (id: string) => void;
  onSelectFile: (id: string) => void;
  /** Adds native context-menu, keyboard and drag interactions to a row. */
  getRowProps?: (node: FileExplorerNode) => FileExplorerRowProps;
  /** Pass null to omit the header when no actions are supplied. */
  heading?: ReactNode;
  actions?: ReactNode;
  empty?: ReactNode;
}
export function FileExplorer({
  nodes,
  virtualRowHeight = 0,
  navigationRef,
  expanded,
  selected,
  selectedIds,
  onToggleFolder,
  onSelectFile,
  getRowProps,
  heading = "Explorer",
  actions,
  empty,
  className,
  ...props
}: FileExplorerProps) {
  const list = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<string | undefined>(undefined);
  const [viewport, setViewport] = useState({ top: 0, height: 0 });
  const rows = useMemo(() => {
    const flat: { node: FileExplorerNode; depth: number }[] = [];
    if (virtualRowHeight > 0) {
      const open = new Set(expanded);
      function visit(items: FileExplorerNode[], depth: number) {
        for (const node of items) {
          flat.push({ node, depth });
          if (node.children && open.has(node.id))
            visit(node.children, depth + 1);
        }
      }
      visit(nodes, 0);
    }
    return flat;
  }, [expanded, nodes, virtualRowHeight]);
  const { positions, inlinePositions } = useMemo(() => {
    const positions = new Map<string, number>();
    const inlinePositions: number[] = [];
    rows.forEach(({ node }, index) => {
      positions.set(node.id, index);
      if (node.renderInline) inlinePositions.push(index);
    });
    return { positions, inlinePositions };
  }, [rows]);
  const virtual = rows.length > 128 && virtualRowHeight > 0;
  useLayoutEffect(() => {
    const element = list.current;
    if (!virtual || !element) return;
    function measure() {
      const top = element!.scrollTop,
        height = element!.clientHeight;
      setViewport((prev) =>
        prev.top === top && prev.height === height ? prev : { top, height },
      );
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    element.addEventListener("scroll", measure, { passive: true });
    return () => {
      observer.disconnect();
      element.removeEventListener("scroll", measure);
    };
  }, [virtual]);
  useImperativeHandle(
    navigationRef,
    () => ({
      reveal(id, focus = false) {
        const element = list.current;
        if (!element) return false;
        const selector = `[data-ss-explorer-row="${CSS.escape(id)}"]`;
        const mounted = element.querySelector<HTMLButtonElement>(selector);
        if (mounted) {
          mounted.scrollIntoView({ block: "nearest", inline: "nearest" });
          if (focus) mounted.focus({ preventScroll: true });
          return true;
        }
        if (!virtual) return false;
        const index = positions.get(id);
        if (index === undefined) return false;
        if (focus) pendingFocus.current = id;
        element.scrollTop = Math.max(
          0,
          index * virtualRowHeight -
            (element.clientHeight - virtualRowHeight) / 2,
        );
        setViewport({ top: element.scrollTop, height: element.clientHeight });
        return true;
      },
    }),
    [positions, virtual, virtualRowHeight],
  );
  useLayoutEffect(() => {
    const id = pendingFocus.current;
    if (id === undefined) return;
    const button = list.current?.querySelector<HTMLButtonElement>(
      `[data-ss-explorer-row="${CSS.escape(id)}"]`,
    );
    if (button) {
      pendingFocus.current = undefined;
      button.focus({ preventScroll: true });
    }
  });
  function renderNode(
    node: FileExplorerNode,
    depth: number,
    recursive: boolean,
  ): ReactNode {
    if (node.renderInline)
      return <div key={`inline:${node.id}`}>{node.renderInline(depth)}</div>;
    const folder = node.children !== undefined;
    const open = expanded.includes(node.id);
    const {
      className: rowClass,
      onKeyDown,
      onClick,
      ...rowProps
    } = getRowProps?.(node) ?? {};
    return (
      <div key={`row:${node.id}`}>
        <button
          {...rowProps}
          type="button"
          data-ss-explorer-row={node.id}
          className={cx(s.row, rowClass)}
          style={{ paddingInlineStart: 8 + depth * 12 }}
          aria-expanded={folder ? open : undefined}
          aria-current={
            !folder &&
            selected === node.id &&
            (!selectedIds || selectedIds.has(node.id))
              ? "true"
              : undefined
          }
          aria-pressed={selectedIds ? selectedIds.has(node.id) : undefined}
          onClick={(event) => {
            onClick?.(event);
            if (!event.defaultPrevented)
              folder ? onToggleFolder(node.id) : onSelectFile(node.id);
          }}
          onKeyDown={(event) => {
            onKeyDown?.(event);
            if (event.defaultPrevented) return;
            if (
              folder &&
              ((event.key === "ArrowRight" && !open) ||
                (event.key === "ArrowLeft" && open))
            ) {
              event.preventDefault();
              onToggleFolder(node.id);
            }
          }}
        >
          <span className={s.chevron} data-open={open} aria-hidden="true">
            {folder && (
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                <path
                  d="m4 2 4 4-4 4"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            )}
          </span>
          <span className={s.icon} aria-hidden="true">
            {node.icon}
          </span>
          <span className={s.label}>{node.label}</span>
        </button>
        {recursive &&
          folder &&
          open &&
          node.children?.map((child) => renderNode(child, depth + 1, true))}
      </div>
    );
  }
  let content: ReactNode;
  if (virtual) {
    const start = Math.max(0, Math.floor(viewport.top / virtualRowHeight) - 8);
    const end =
      Math.ceil((viewport.top + viewport.height) / virtualRowHeight) + 8;
    // Keep selection and expanded folders mounted so focus and inline editors keep
    // their DOM hosts, even when the user scrolls far away.
    const keep = new Set(expanded);
    if (selected !== undefined) keep.add(selected);
    const visible = new Set(inlinePositions);
    for (let i = start; i < Math.min(rows.length, end); i++) visible.add(i);
    for (const id of keep) {
      const index = positions.get(id);
      if (index !== undefined) visible.add(index);
    }
    const items: ReactNode[] = [];
    let cursor = 0;
    function spacer(until: number) {
      if (cursor < until)
        items.push(
          <div
            key={`spacer:${until}`}
            aria-hidden="true"
            style={{ height: (until - cursor) * virtualRowHeight }}
          />,
        );
    }
    for (const index of [...visible].sort((a, b) => a - b)) {
      spacer(index);
      const { node, depth } = rows[index];
      items.push(renderNode(node, depth, false));
      cursor = index + 1;
    }
    spacer(rows.length);
    content = items;
  } else content = nodes.map((node) => renderNode(node, 0, true));
  return (
    <div className={cx(s.root, className)} {...props}>
      {(heading != null || actions != null) && (
        <header className={s.heading}>
          <span>{heading}</span>
          {actions}
        </header>
      )}
      <div ref={list} className={s.content} data-empty={!nodes.length}>
        {nodes.length ? content : empty}
      </div>
    </div>
  );
}
