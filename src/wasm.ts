// The Go parser as WebAssembly, without I/O: src/parse.ts and the browser playground both start it from bytes.
import type { File } from './ast.ts'

export type Dialect = 'zsh' | 'bash'
export interface Parsed {
  dialect: Dialect
  file: File
}

export class ParserUnavailable extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(`hookshot parser: ${message}`, options)
  }
}

export type RawParse = (src: string, dialect: number) => string | null
interface GoRuntime {
  importObject: WebAssembly.Imports
  exited: boolean
  run(instance: WebAssembly.Instance): Promise<void>
}
declare global {
  var Go: (new () => GoRuntime) | undefined
  var __hookshotRegister: ((fn: RawParse) => void) | undefined
}

/** Needs wasm_exec.js loaded first. The Go program hands over its parse function during go.run(). */
export async function startGo(bytes: Uint8Array<ArrayBuffer>, onExit: (error?: unknown) => void): Promise<RawParse> {
  if (!globalThis.Go) throw new Error('wasm_exec.js did not define Go')
  const go = new globalThis.Go()
  const { instance } = await WebAssembly.instantiate(bytes, go.importObject)

  let fn: RawParse | undefined
  globalThis.__hookshotRegister = (f) => (fn = f)
  const done = go.run(instance)
  delete globalThis.__hookshotRegister
  done.then(() => onExit(), onExit)
  if (!fn || go.exited) throw new Error('hsparse.wasm did not register its parse function')

  const parse = fn
  return (src, dialect) => {
    if (go.exited) throw new ParserUnavailable('wasm runtime has exited')
    try {
      return parse(src, dialect)
    } catch (e) {
      if (go.exited) onExit(e)
      throw e
    }
  }
}

const dialects: ReadonlyArray<readonly [Dialect, number]> = [
  ['zsh', 0],
  ['bash', 1],
]

/** Zsh first, then bash, as guardrails does. Null when neither accepts the text. */
export function parseWith(raw: RawParse, text: string): Parsed | null {
  for (const [dialect, n] of dialects) {
    const json = raw(text, n)
    if (json !== null) return { dialect, file: JSON.parse(json) as File }
  }
  return null
}
