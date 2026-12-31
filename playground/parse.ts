// Stands in for src/parse.ts in the browser bundle (see scripts/playground.ts): WASM only, loaded by the page.
import '../native/build/wasm_exec.js'
import { type Parsed, ParserUnavailable, type RawParse, parseWith, startGo } from '../src/wasm.ts'

let raw: RawParse | undefined

export async function loadParser(bytes: Uint8Array<ArrayBuffer>): Promise<void> {
  raw = await startGo(bytes, () => (raw = undefined))
}

/** Rejects until loadParser() is done, which the engine reports as an Unknown (ask). */
export async function parse(text: string): Promise<Parsed | null> {
  if (!raw) throw new ParserUnavailable('not loaded')
  return parseWith(raw, text)
}
