import { describe, expect, it } from 'vitest'

import { receiveDownload, useKoharuStore } from '@/lib/store'

describe('editor state', () => {
  it('retains failed downloads until they are dismissed', () => {
    useKoharuStore.setState({ downloads: {} })
    receiveDownload({
      state: { Failed: 'network unavailable' },
      id: 9,
      name: 'weights.bin',
      completed: 0,
      total: 0,
    })
    expect(useKoharuStore.getState().downloads[9]).toMatchObject({
      state: { Failed: 'network unavailable' },
      name: 'weights.bin',
    })

    useKoharuStore.getState().dismissDownload(9)
    expect(useKoharuStore.getState().downloads[9]).toBeUndefined()
  })

  it('defaults paint brush color to pure white (#FFFFFF)', () => {
    expect(useKoharuStore.getState().brush.color).toBe('#FFFFFF')
  })

  it('clamps interface scaling to the 80%–200% range', () => {
    const { setUiScale } = useKoharuStore.getState()
    expect(useKoharuStore.getState().uiScale).toBe(1)
    setUiScale(0.5)
    expect(useKoharuStore.getState().uiScale).toBe(0.8)
    setUiScale(2.5)
    expect(useKoharuStore.getState().uiScale).toBe(2)
    setUiScale(1.25)
    expect(useKoharuStore.getState().uiScale).toBe(1.25)
    setUiScale(Number.NaN)
    expect(useKoharuStore.getState().uiScale).toBe(1)
  })
})
