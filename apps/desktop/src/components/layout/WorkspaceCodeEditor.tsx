import { useState } from 'react'
import { CodeEditor, type CodeEditorProps } from '../ui/components/code-editor/CodeEditor'
import { Tooltip } from '../ui/components/tooltip/Tooltip'

// Monaco owns and virtualizes the gutter DOM. Attach the existing TideCode
// tooltip to the hovered chevron without wrapping or intercepting the control.
const foldControl = [
  '.codicon-folding-expanded', '.codicon-folding-collapsed',
  '.codicon-folding-manual-expanded', '.codicon-folding-manual-collapsed',
].join(', ')

interface FoldHint { anchor: Element; label: string }

export function WorkspaceCodeEditor(props: CodeEditorProps) {
  const [hint, setHint] = useState<FoldHint>()
  return <>
    <CodeEditor {...props} detectIndentation folding indentationGuides lineNumbersMinChars={5}
      onEditorMount={editor => {
        const markScrolled = () => {
          const node = editor.getDomNode()
          const top = editor.getScrollTop()
          node?.toggleAttribute('data-workspace-scrolled', top > 0)
          node?.toggleAttribute('data-workspace-scroll-ahead', top + editor.getLayoutInfo().height < editor.getScrollHeight() - 1)
        }
        markScrolled()
        editor.onDidLayoutChange(markScrolled)
        editor.onDidScrollChange(() => {
          markScrolled()
          setHint(undefined)
        })
        editor.onDidChangeModelContent(() => setHint(undefined))
        props.onEditorMount?.(editor)
      }}
      onPointerMove={event => {
        const anchor = event.pointerType !== 'touch' && event.target instanceof Element
          ? event.target.closest(foldControl) : null
        if (!anchor || !event.currentTarget.contains(anchor)) {
          setHint(previous => previous ? undefined : previous)
          return
        }
        const label = anchor.classList.contains('codicon-folding-collapsed') ||
          anchor.classList.contains('codicon-folding-manual-collapsed')
          ? 'Click to expand the range.' : 'Click to collapse the range.'
        anchor.removeAttribute('title')
        setHint(previous => previous?.anchor === anchor && previous.label === label ? previous : { anchor, label })
      }}
      onPointerDown={() => setHint(undefined)}
      onPointerLeave={() => setHint(undefined)}
    />
    {hint?.anchor.isConnected && <Tooltip target={hint.anchor} content={hint.label} side="right" />}
  </>
}
