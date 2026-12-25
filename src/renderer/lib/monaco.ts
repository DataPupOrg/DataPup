/// <reference types="vite/client" />
import { loader } from '@monaco-editor/react'
import * as monaco from 'monaco-editor'
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker'
import JsonWorker from 'monaco-editor/esm/vs/language/json/json.worker?worker'

// By default the editor is downloaded from a CDN at runtime. Use the bundled copy instead.
self.MonacoEnvironment = {
  getWorker: (_workerId, label) => (label === 'json' ? new JsonWorker() : new EditorWorker())
}

loader.config({ monaco })

export const EDITOR_FONT = "'JetBrains Mono Variable', Menlo, Consolas, monospace"

// An editor that opens before the font has loaded places its cursor by the wrong letter width
void document.fonts.load(`13px ${EDITOR_FONT}`).then(() => monaco.editor.remeasureFonts())
