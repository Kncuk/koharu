import { QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { ContextBar } from '@/components/editor/ContextBar'
import { TypeBar } from '@/components/editor/TypeBar'
import { fontsKey, pageKey, preferencesKey, queryClient } from '@/lib/queries'
import { setStyle } from '@/lib/scene'
import { useKoharuStore } from '@/lib/store'
import { commands, type Change, type Layer, type Op, type Value } from '@koharu/ipc/protocol'

const bounds = { x: 0, y: 0, width: 80, height: 40 }
const content = [{ insert: 'Hello' }]
const base = { visible: true, locked: false, opacity: 1, blend: 'normal', attributes: {} } as const
const changed = {
  revision: '2',
  created: [],
  layers: [],
  pages: { added: [], removed: [], changed: [], reordered: false },
  history: { current: 1, steps: [] },
} satisfies Change

/** Shows the type bar on `layers`, all selected, and spies on the edits it sends. */
function showBar(layers: Layer[]) {
  queryClient.setQueryData(pageKey, { id: 'p', size: bounds, background: null, layers })
  queryClient.setQueryData(preferencesKey, { renderer: {} })
  queryClient.setQueryData(fontsKey, [])
  useKoharuStore.setState({ selectedLayers: layers.map(({ id }) => id), selectionBounds: bounds })
  const edit = vi.spyOn(commands, 'edit').mockResolvedValue(changed)
  render(
    <QueryClientProvider client={queryClient}>
      <TypeBar />
    </QueryClientProvider>,
  )
  return edit
}

/** Whether `op` changes a frame: a text's own, or a block's translation's. */
function framed(op: Op): boolean {
  if (op.op !== 'update_layer') return false
  const patch = op.patch as { frame?: Value; translation?: { frame?: Value } }
  return patch.frame !== undefined || patch.translation?.frame !== undefined
}

/** Selects a balloon's translation in a path and one outside balloons in a box, both fitted by
 * `fit`, then a growing box, point text, and a block not translated yet, and picks `choice` in
 * the type bar's font size menu. Returns the frame ops of each edit it sent. */
async function chooseSize(fit: 'none' | 'best', choice: string): Promise<() => Op[][]> {
  const layers: Layer[] = [
    {
      ...base,
      id: 'balloon',
      name: 'balloon',
      kind: 'block',
      source: { content },
      translation: { content, frame: { path: { path: 'M0 0H80V40H0Z', fit } } },
    },
    {
      ...base,
      id: 'sign',
      name: 'sign',
      kind: 'block',
      source: { content },
      translation: { content, frame: { box: { bounds, fit } } },
    },
    {
      ...base,
      id: 'note',
      name: 'note',
      kind: 'text',
      content,
      frame: { box: { bounds, fit: 'grow' } },
    },
    { ...base, id: 'caption', name: 'caption', kind: 'text', content, frame: 'point' },
    {
      ...base,
      id: 'untranslated',
      name: 'untranslated',
      kind: 'block',
      source: { content, frame: { box: { bounds } } },
    },
  ]
  const edit = showBar(layers)
  fireEvent.click(screen.getByLabelText('Choose font size'))
  fireEvent.click(await screen.findByRole('menuitemradio', { name: choice }))
  return () => edit.mock.calls.map(([{ ops }]) => ops.filter(framed))
}

const translated = (layer: string, frame: 'box' | 'path', fit: string): Op => ({
  op: 'update_layer',
  layer,
  patch: { translation: { frame: { [frame]: { fit } } } },
})

describe('type bar font size', () => {
  it("stops each fitted frame, a box or a path, fitting a chosen size, in the size's step", async () => {
    const frameEdits = await chooseSize('best', '24')
    await waitFor(() =>
      expect(frameEdits()).toEqual([
        [
          translated('balloon', 'path', 'none'),
          translated('sign', 'box', 'none'),
          translated('untranslated', 'box', 'none'),
        ],
      ]),
    )
  })

  it('fits each frame, a box or a path, for Auto, leaving texts without one alone', async () => {
    const frameEdits = await chooseSize('none', 'Auto')
    await waitFor(() =>
      expect(frameEdits()).toEqual([
        [
          translated('balloon', 'path', 'best'),
          translated('sign', 'box', 'best'),
          { op: 'update_layer', layer: 'note', patch: { frame: { box: { fit: 'best' } } } },
          translated('untranslated', 'box', 'best'),
        ],
      ]),
    )
  })
})

describe('type bar on locked texts', () => {
  it('changes the selected texts not locked, themselves or by a group, in one step', async () => {
    const text = (id: string, locked = false): Layer => ({
      ...base,
      id,
      name: id,
      locked,
      kind: 'text',
      content,
      frame: 'point',
    })
    const group: Layer = {
      ...base,
      id: 'group',
      name: 'group',
      locked: true,
      kind: 'group',
      children: [text('grouped')],
    }
    const edit = showBar([text('free'), text('held', true), group])
    fireEvent.click(screen.getByLabelText('Vertical'))
    await waitFor(() => expect(edit).toHaveBeenCalledTimes(1))
    expect(edit.mock.calls[0][0].ops).toEqual([
      { op: 'update_layer', layer: 'free', patch: { direction: 'vertical' } },
    ])
  })

  it('takes no input when every selected text is locked', () => {
    showBar([{ ...base, id: 'held', name: 'held', locked: true, kind: 'text', content }])
    expect(screen.getByTestId('type-bar')).toHaveAttribute('inert')
  })
})

describe('restyling a text', () => {
  it('takes its characters own size off and keeps their ruby', async () => {
    const edit = vi.spyOn(commands, 'edit').mockResolvedValue(changed)
    const spans = [{ insert: 'sword', ruby: 'Excalibur', attributes: { size: 40, weight: 700 } }]
    const layer: Layer = { ...base, id: 't', name: 't', kind: 'text', content: spans }
    await setStyle([layer], { chars: { size: 24 } })
    expect(edit.mock.lastCall?.[0].ops[1]).toEqual({
      op: 'set_rich_text',
      layer: 't',
      spans: [{ insert: 'sword', ruby: 'Excalibur', attributes: { weight: 700 } }],
    })
  })
})

describe('context bar positioning under interface scaling', () => {
  it('places the bar in CSS pixels from the camera’s unscaled DIPs', async () => {
    vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(1200)
    vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(800)
    useKoharuStore.setState({
      camera: { zoom: 1, x: 150, y: 90, turn: 0, about_x: 400, about_y: 300 },
      uiScale: 1.5,
    })
    const { container, rerender } = render(<div data-testid='canvas' />)
    const canvas = container.firstElementChild as HTMLElement
    vi.spyOn(canvas, 'clientWidth', 'get').mockReturnValue(800)
    vi.spyOn(canvas, 'clientHeight', 'get').mockReturnValue(600)
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 50, 800, 600))

    rerender(
      <div data-testid='canvas'>
        <ContextBar bounds={{ x: 0, y: 0, width: 120, height: 60 }}>Bar</ContextBar>
      </div>,
    )
    const bar = screen.getByRole('toolbar', { hidden: true })
    vi.spyOn(bar, 'offsetWidth', 'get').mockReturnValue(100)
    vi.spyOn(bar, 'offsetHeight', 'get').mockReturnValue(32)
    vi.spyOn(bar, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, 32))

    window.dispatchEvent(new Event('resize'))
    await waitFor(() => {
      // Reference rect: left 100 + 150/1.5 = 200, top 50 + 90/1.5 = 110, size 80×40.
      // Centred below with an 8 px gap: x = 200 + 40 - 50 = 190, y = 110 + 40 + 8 = 158.
      expect(bar.style.visibility).toBe('visible')
      expect(bar.style.transform).toBe('translate(190px, 158px)')
    })
  })
})
