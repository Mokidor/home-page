/**
 * CodeMirror 6 CSS editor (design.md §0: "CodeMirror CSS 编辑器与实时预览").
 *
 * Loaded through React.lazy from CssSection so the ~200 KB of editor code lands
 * in its own chunk and never touches the first-paint budget — it is fetched only
 * when the operator actually expands the CSS editor.
 *
 * Deliberately imperative: CodeMirror owns its DOM, so the view is created once
 * and external value changes are pushed in via a transaction. Re-creating the
 * view on every React render would lose cursor position and undo history.
 */

import { useEffect, useRef } from "react";
import { basicSetup, EditorView } from "codemirror";
import { EditorState, type Extension } from "@codemirror/state";
import { keymap } from "@codemirror/view";
import { css as cssLang } from "@codemirror/lang-css";

export interface CssCodeEditorProps {
  value: string;
  onChange: (next: string) => void;
  /** Accessible name for the editor region. */
  ariaLabel: string;
}

export function CssCodeEditor({
  value,
  onChange,
  ariaLabel,
}: CssCodeEditorProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  /** Latest onChange without re-creating the editor when the prop changes. */
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  // Create the view once.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    /*
     * `basicSetup` from the codemirror meta-package bundles line numbers, undo
     * history, bracket matching, indent-on-input and the default keymap. Using
     * it (instead of importing each @codemirror/* package directly) also keeps
     * the dependency list to the four packages actually declared in
     * package.json — pnpm's strict resolution rejects transitive imports.
     */
    const extensions: Extension[] = [
      basicSetup,
      cssLang(),
      EditorView.lineWrapping,
      keymap.of([
        {
          // Ctrl/Cmd+S saves without leaving the editor.
          key: "Mod-s",
          preventDefault: true,
          run: () => {
            hostRef.current?.dispatchEvent(
              new CustomEvent("beacon:css-save", { bubbles: true }),
            );
            return true;
          },
        },
      ]),
      EditorView.updateListener.of((update) => {
        if (!update.docChanged) return;
        onChangeRef.current(update.state.doc.toString());
      }),
      EditorView.theme({
        "&": { fontSize: "12.5px", backgroundColor: "transparent" },
        ".cm-content": {
          fontFamily: "var(--hp-font-mono, ui-monospace, monospace)",
        },
        ".cm-gutters": {
          backgroundColor: "transparent",
          border: "none",
          opacity: "0.6",
        },
        "&.cm-focused": { outline: "none" },
      }),
    ];

    const view = new EditorView({
      state: EditorState.create({ doc: value, extensions }),
      parent: host,
    });
    viewRef.current = view;
    view.contentDOM.setAttribute("aria-label", ariaLabel);

    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // Intentionally one-shot: value/ariaLabel updates are handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Push external value changes (discard, restore, import) into the document.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current === value) return;
    view.dispatch({
      changes: { from: 0, to: current.length, insert: value },
    });
  }, [value]);

  useEffect(() => {
    viewRef.current?.contentDOM.setAttribute("aria-label", ariaLabel);
  }, [ariaLabel]);

  return <div className="bs-css-editor-host" ref={hostRef} />;
}

export default CssCodeEditor;
