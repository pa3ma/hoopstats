import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import App from '../../src/App'

beforeEach(() => { window.location.hash = '#/' })
afterEach(() => { cleanup(); window.location.hash = '' })

describe('license screen', () => {
  it('opens from home, shows packages with their license texts, and goes back', async () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'オープンソースライセンス' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'オープンソースライセンス' })).toBeTruthy()
    const text = document.body.textContent!
    for (const s of ['react-dom', 'dexie-react-hooks', 'workbox-precaching', 'Permission is hereby granted',
      'END OF TERMS AND CONDITIONS', 'David Fahlander']) expect(text).toContain(s)
    fireEvent.click(screen.getByRole('button', { name: 'ホーム' }))
    expect(await screen.findByRole('button', { name: '新しい試合' })).toBeTruthy()
  })
})
