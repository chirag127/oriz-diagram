import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ initialize: vi.fn(), parse: vi.fn(), render: vi.fn() }))
vi.mock('mermaid', () => ({ default: api }))

beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
  api.parse.mockReset().mockResolvedValue({ diagramType: 'flowchart' })
  api.render.mockReset().mockResolvedValue({ svg: '<svg></svg>' })
})

describe('Mermaid rendering', () => {
  it('uses native SVG labels without relaxing strict security', async () => {
    const { renderMermaid } = await import('../src/lib/mermaid')
    expect(await renderMermaid('flowchart TD\nA-->B')).toEqual({ svg: '<svg></svg>' })
    expect(api.initialize).toHaveBeenCalledWith(expect.objectContaining({
      startOnLoad: false,
      securityLevel: 'strict',
      htmlLabels: false,
      flowchart: { curve: 'basis' },
    }))
    expect(api.parse).toHaveBeenCalledWith('flowchart TD\nA-->B')
    expect(api.render).toHaveBeenCalledWith(expect.any(String), 'flowchart TD\nA-->B')
  })

  it('initializes once and assigns distinct render identifiers', async () => {
    const { renderMermaid } = await import('../src/lib/mermaid')
    await renderMermaid('flowchart TD\nA-->B')
    await renderMermaid('flowchart TD\nB-->C')
    expect(api.initialize).toHaveBeenCalledTimes(1)
    expect(api.render.mock.calls[0][0]).not.toBe(api.render.mock.calls[1][0])
  })

  it('does not render invalid input and returns the validation error', async () => {
    api.parse.mockRejectedValue(new Error('Invalid diagram'))
    const { renderMermaid, validateMermaid } = await import('../src/lib/mermaid')
    await expect(renderMermaid('invalid')).rejects.toThrow('Invalid diagram')
    expect(api.render).not.toHaveBeenCalled()
    expect(await validateMermaid('invalid')).toBe('Invalid diagram')
  })
})
