import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, AlertDescription, AlertTitle, Badge, Button, Card, Label, Textarea } from '@chirag127/oriz-shell'
import { downloadBlob, onDropZone, readAsText } from '../lib/file'
import { TEMPLATES, slugForFile, type Template } from '../lib/templates'
import { svgToBlob, svgToPngBlob } from '../lib/export'

type Status = 'idle' | 'rendering' | 'ok' | 'error'
type AiTask = null | 'generate' | 'fix'

const STORAGE_KEY = 'oriz-diagram:code'

export default function Editor() {
  const [code, setCode] = useState<string>(TEMPLATES[0].code)
  const [svg, setSvg] = useState<string>('')
  const [status, setStatus] = useState<Status>('idle')
  const [error, setError] = useState<string>('')
  const [libLoading, setLibLoading] = useState(false)
  const [activeTpl, setActiveTpl] = useState<string>(TEMPLATES[0].id)
  const [aiTask, setAiTask] = useState<AiTask>(null)
  const [aiPrompt, setAiPrompt] = useState('')
  const [aiOpen, setAiOpen] = useState(false)
  const [aiError, setAiError] = useState('')
  const [zoom, setZoom] = useState(1)

  const previewRef = useRef<HTMLDivElement>(null)
  const dropRef = useRef<HTMLDivElement>(null)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // restore last code
  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY)
      if (saved) {
        setCode(saved)
        setActiveTpl('')
      }
    } catch {
      /* ignore */
    }
  }, [])

  const loadedRef = useRef(false)

  const render = useCallback(async (src: string) => {
    if (!src.trim()) {
      setSvg('')
      setStatus('idle')
      setError('')
      return
    }
    setStatus('rendering')
    if (!loadedRef.current) setLibLoading(true)
    try {
      const { renderMermaid } = await import('../lib/mermaid')
      loadedRef.current = true
      setLibLoading(false)
      const res = await renderMermaid(src)
      setSvg(res.svg)
      setStatus('ok')
      setError('')
    } catch (e) {
      setLibLoading(false)
      setStatus('error')
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [])

  // debounced live render
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => {
      render(code)
      try {
        localStorage.setItem(STORAGE_KEY, code)
      } catch {
        /* ignore quota */
      }
    }, 350)
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current)
    }
  }, [code, render])

  // drag-drop .mmd / .txt files onto preview
  useEffect(() => {
    const el = dropRef.current
    if (!el) return
    return onDropZone(el, async (files) => {
      const f = files[0]
      if (!f) return
      const text = await readAsText(f)
      setCode(text)
      setActiveTpl('')
    })
  }, [])

  const pickTemplate = (t: Template) => {
    setCode(t.code)
    setActiveTpl(t.id)
  }

  const exportSvg = () => {
    if (!svg) return
    downloadBlob(svgToBlob(svg), `${slugForFile(code)}.svg`)
  }

  const exportPng = async () => {
    if (!svg) return
    try {
      const blob = await svgToPngBlob(svg, 2)
      downloadBlob(blob, `${slugForFile(code)}.png`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'PNG export failed')
    }
  }

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(code)
    } catch {
      /* clipboard blocked */
    }
  }

  const startGenerate = () => {
    setAiOpen(true)
    setAiError('')
  }

  const submitGenerate = async () => {
    if (!aiPrompt.trim()) return
    setAiTask('generate')
    setAiError('')
    const controller = new AbortController()
    try {
      const { describeToMermaid } = await import('../lib/ai')
      const out = await describeToMermaid(aiPrompt.trim(), controller.signal)
      if (out.trim()) {
        setCode(out.trim())
        setActiveTpl('')
        setAiOpen(false)
      }
    } catch {
      setAiError('AI unavailable right now (all providers busy). Core editor still works — edit manually.')
    } finally {
      setAiTask(null)
    }
  }

  const startFix = async () => {
    setAiTask('fix')
    setAiError('')
    const controller = new AbortController()
    try {
      const { fixMermaid } = await import('../lib/ai')
      const out = await fixMermaid(code, error || undefined, controller.signal)
      if (out.trim()) setCode(out.trim())
    } catch {
      setAiError('AI unavailable right now (all providers busy). Edit manually.')
    } finally {
      setAiTask(null)
    }
  }

  const lineCount = useMemo(() => code.split('\n').length, [code])

  return (
    <section className="dg-editor">
      <div className="dg-toolbar" role="toolbar" aria-label="Templates and actions">
        <div className="dg-templates" role="group" aria-label="Diagram templates">
          {TEMPLATES.map((t) => (
            <Button
              key={t.id}
              type="button"
              size="sm"
              variant={activeTpl === t.id ? 'default' : 'outline'}
              className="rounded-full"
              aria-pressed={activeTpl === t.id}
              onClick={() => pickTemplate(t)}
            >
              {t.label}
            </Button>
          ))}
        </div>
        <div className="dg-actions">
          <Button type="button" variant="outline" onClick={startGenerate}>
            <span aria-hidden>✦</span> AI: describe
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={startFix}
            disabled={aiTask === 'fix' || status !== 'error'}
            title="Ask AI to fix the current syntax error"
          >
            {aiTask === 'fix' ? 'Fixing…' : 'AI: fix syntax'}
          </Button>
          <Button type="button" variant="outline" onClick={copyCode}>Copy code</Button>
          <Button type="button" variant="outline" onClick={exportSvg} disabled={!svg}>Export SVG</Button>
          <Button type="button" onClick={exportPng} disabled={!svg}>Export PNG</Button>
        </div>
      </div>

      {aiOpen && (
        <Card className="gap-0 p-4">
          <Label htmlFor="dg-ai-prompt" className="mb-2 block font-semibold">
            Describe your process in plain English — AI writes the Mermaid for you
          </Label>
          <div className="flex flex-wrap items-stretch gap-3">
            <Textarea
              id="dg-ai-prompt"
              className="min-h-16 flex-[1_1_20rem] resize-y"
              rows={2}
              placeholder="e.g. User signs up, verifies email, then can log in; if verification fails, retry up to 3 times"
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
            />
            <div className="flex flex-col gap-2">
              <Button
                type="button"
                onClick={submitGenerate}
                disabled={aiTask === 'generate' || !aiPrompt.trim()}
              >
                {aiTask === 'generate' ? 'Thinking…' : 'Generate'}
              </Button>
              <Button type="button" variant="outline" onClick={() => setAiOpen(false)}>Close</Button>
            </div>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">AI is optional polish. If providers are down, keep editing by hand — nothing breaks.</p>
        </Card>
      )}
      {aiError && (
        <Alert variant="destructive" role="status">
          <AlertDescription>{aiError}</AlertDescription>
        </Alert>
      )}

      <div className="dg-split">
        <Card className="dg-pane gap-0 overflow-hidden p-0">
          <div className="dg-pane-head">
            <Badge variant="outline" className="uppercase">code</Badge>
            <span className="dg-pane-meta">{lineCount} lines</span>
          </div>
          <Textarea
            className="dg-code-input rounded-none border-0 shadow-none"
            spellCheck={false}
            value={code}
            onChange={(e) => {
              setCode(e.target.value)
              setActiveTpl('')
            }}
            aria-label="Mermaid diagram source"
          />
        </Card>

        <Card className="dg-pane gap-0 overflow-hidden p-0" ref={dropRef}>
          <div className="dg-pane-head">
            <Badge variant="outline" className="uppercase">preview</Badge>
            <span className="dg-pane-meta" aria-live="polite">
              {status === 'rendering' ? 'rendering…' : status === 'error' ? 'error' : status === 'ok' ? 'valid' : 'ready'}
            </span>
            <span className="dg-zoom">
              <Button type="button" variant="outline" size="icon-xs" onClick={() => setZoom((z) => Math.max(0.25, +(z - 0.25).toFixed(2)))} aria-label="Zoom out">−</Button>
              <span className="dg-zoom-val">{Math.round(zoom * 100)}%</span>
              <Button type="button" variant="outline" size="icon-xs" onClick={() => setZoom((z) => Math.min(4, +(z + 0.25).toFixed(2)))} aria-label="Zoom in">+</Button>
            </span>
          </div>

          <div className="dg-preview-wrap">
            {libLoading && (
              <div className="dg-loading">
                <span className="dg-spinner" aria-hidden />
                Loading renderer… (~loads once)
              </div>
            )}
            {status === 'error' && !libLoading && (
              <Alert variant="destructive" className="max-w-[46ch]">
                <AlertTitle>Syntax error</AlertTitle>
                <AlertDescription>
                  <pre className="dg-error-pre">{error}</pre>
                  <p>Fix the code, pick a template, or hit <em>AI: fix syntax</em>.</p>
                </AlertDescription>
              </Alert>
            )}
            {status !== 'error' && !svg && !libLoading && (
              <div className="dg-empty">
                <p className="dg-empty-title">Drop a <code>.mmd</code> file or start typing</p>
                <p>Live preview renders as you type. Pick a template above to begin.</p>
              </div>
            )}
            {svg && status !== 'error' && (
              <div
                ref={previewRef}
                className="dg-preview"
                style={{ transform: `scale(${zoom})` }}
                // mermaid output is sanitized (securityLevel: 'strict')
                dangerouslySetInnerHTML={{ __html: svg }}
              />
            )}
          </div>
        </Card>
      </div>
    </section>
  )
}
