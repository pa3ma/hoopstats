import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin } from 'vite'
import type { LicenseGroup } from 'virtual:licenses'

/** Third-party packages whose code ends up in dist/. */
const SHIPPED = [
  // App bundle; the build fails when a bundled package is missing here.
  'react', 'react-dom', 'scheduler', 'dexie', 'dexie-react-hooks',
  // Generated service worker and the helpers around it.
  'workbox-core', 'workbox-precaching', 'workbox-routing', 'workbox-strategies',
  '@trickfilm400/rollup-plugin-off-main-thread', 'vite-plugin-pwa', 'vite',
]

const MODULES = join(import.meta.dirname, '..', 'node_modules')
const read = (name: string, file: string) => readFileSync(join(MODULES, name, file), 'utf8').replace(/\r\n/g, '\n').trim()

/** Shipped packages grouped by identical license text, read from the installed versions. */
export function licenseGroups(): LicenseGroup[] {
  const groups = new Map<string, LicenseGroup>()
  for (const name of SHIPPED) {
    const { version, license } = JSON.parse(read(name, 'package.json')) as { version: string; license: string }
    const file = ['LICENSE', 'LICENSE.md'].find(f => existsSync(join(MODULES, name, f)))
    if (!file) throw new Error(`No license file found for ${name}`)
    // Vite appends the licenses of its own build tools, which are not shipped.
    const text = read(name, file).split('\n# Licenses of bundled dependencies')[0].trim()
    const key = text.replace(/\s+/g, ' ')
    const group = groups.get(key) ?? { packages: [], notices: [], text }
    group.packages.push({ name, version, license })
    if (existsSync(join(MODULES, name, 'NOTICE'))) group.notices.push(read(name, 'NOTICE'))
    groups.set(key, group)
  }
  return [...groups.values()]
}

/** Packages among the bundled module ids that are not listed in SHIPPED. */
export function unlistedPackages(moduleIds: string[]): string[] {
  const found = moduleIds.flatMap(id => id.match(/.*node_modules\/((?:@[^/]+\/)?[^/]+)/)?.[1] ?? [])
  return [...new Set(found)].filter(name => !SHIPPED.includes(name))
}

/** Serves the list as `virtual:licenses` and stops the build when a bundled package is not on it. */
export function licenses(): Plugin {
  const id = 'virtual:licenses'
  return {
    name: 'licenses',
    resolveId: source => (source === id ? `\0${id}` : undefined),
    load: source => (source === `\0${id}` ? `export default ${JSON.stringify(licenseGroups())}` : undefined),
    generateBundle(_, bundle) {
      const missing = unlistedPackages(Object.values(bundle).flatMap(c => (c.type === 'chunk' ? Object.keys(c.modules) : [])))
      if (missing.length) this.error(`Add to SHIPPED in scripts/licenses.ts: ${missing.join(', ')}`)
    },
  }
}
