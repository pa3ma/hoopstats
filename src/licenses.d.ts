declare module 'virtual:licenses' {
  export interface LicenseGroup {
    packages: { name: string; version: string; license: string }[]
    notices: string[]
    text: string
  }
  const groups: LicenseGroup[]
  export default groups
}
