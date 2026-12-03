import { pathToFileURL } from 'node:url'

/** True when this module is the script being run (works with spaces and on Windows). */
export function isMain(metaUrl: string) {
  return !!process.argv[1] && metaUrl === pathToFileURL(process.argv[1]).href
}
