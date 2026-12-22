import { describe, expect, it } from 'vitest'
import pkg from '../package.json'
import { licenseGroups, unlistedPackages } from '../scripts/licenses'

const groups = licenseGroups()
const names = groups.flatMap(g => g.packages.map(p => p.name))
const groupOf = (name: string) => groups.find(g => g.packages.some(p => p.name === name))!

describe('third-party licenses', () => {
  it('lists every runtime dependency and the generated service worker code', () => {
    for (const name of Object.keys(pkg.dependencies)) expect(names).toContain(name)
    for (const name of ['scheduler', 'workbox-core', 'workbox-precaching', 'workbox-routing', 'workbox-strategies',
      '@trickfilm400/rollup-plugin-off-main-thread']) expect(names).toContain(name)
    expect(new Set(names).size).toBe(names.length)
  })

  it('carries the full license texts, copyright lines and the Dexie NOTICE', () => {
    expect(groupOf('react').text).toMatch(/Copyright \(c\) Facebook[\s\S]*Permission is hereby granted/)
    expect(groupOf('workbox-core').text).toMatch(/Copyright 2018 Google LLC[\s\S]*Permission is hereby granted/)
    expect(groupOf('dexie').text).toMatch(/Apache License\s+Version 2\.0[\s\S]*END OF TERMS AND CONDITIONS/)
    expect(groupOf('dexie').notices.join('\n')).toContain('Copyright (c) 2014-2017 David Fahlander')
    expect(groupOf('@trickfilm400/rollup-plugin-off-main-thread').text).toContain('Copyright 2018 Google Inc.')
    // Vite's file also holds the licenses of its own build tools, which are not shipped.
    expect(groupOf('vite').text).toContain('VoidZero')
    expect(groupOf('vite').text).not.toContain('Bundled dependencies')
  })

  it('finds bundled packages that are missing from the list', () => {
    expect(unlistedPackages([
      '/x/src/main.tsx', '/x/node_modules/react/index.js', '\0/x/node_modules/dexie/a.mjs?commonjs-es-import',
      '/x/node_modules/foo/index.js', '/x/node_modules/foo/b.js', '/x/node_modules/@a/b/node_modules/@c/d/e.js',
    ])).toEqual(['foo', '@c/d'])
  })
})
