import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { type BackendEvent, type BackendState, next } from './backend-state.ts'
import { buildDir } from './root.ts'
import { type Parsed, ParserUnavailable, type RawParse, parseWith, startGo } from './wasm.ts'

export type { BackendState } from './backend-state.ts'
export type Backend = 'native' | 'wasm'

export type { File, Node, Pos } from './ast.ts'
export { type Dialect, type Parsed, ParserUnavailable } from './wasm.ts'

const toError = (e: unknown) => (e instanceof Error ? e : new Error(String(e)))

interface Slot {
  status: BackendState
  raw?: RawParse
  pending?: Promise<RawParse>
  generation: number
}
const slots: Record<Backend, Slot> = {
  native: { status: { state: 'idle' }, generation: 0 },
  wasm: { status: { state: 'idle' }, generation: 0 },
}
const dispatch = (b: Backend, e: BackendEvent) => {
  slots[b].status = next(slots[b].status, e)
}

/** The prebuilt addon for a platform, as CI and `hookshot fetch-parser` name it. */
export const nativeAsset = (platform: string = process.platform, arch: string = process.arch) => `hsparse-${platform}-${arch}.node`
let nativeFile: string | undefined

// The platform build first, then a local build.sh output; a file that exists but won't load is an error, not skipped.
function startNative(): RawParse {
  const req = createRequire(import.meta.url)
  const errors: unknown[] = []
  for (const name of [nativeAsset(), 'hsparse.node']) {
    const file = fileURLToPath(new URL(name, buildDir))
    if (!existsSync(file)) continue
    try {
      const addon = req(file) as { parse: RawParse }
      nativeFile = file
      return addon.parse
    } catch (e) {
      errors.push(e)
    }
  }
  if (errors.length === 1) throw errors[0]
  if (errors.length) throw new AggregateError(errors, 'native addon did not load')
  throw new Error(`no ${nativeAsset()} in ${fileURLToPath(buildDir)}; run native/build.sh or hookshot fetch-parser`)
}

// The Go program exiting later moves the slot to exited, unless a newer start has replaced it.
async function startWasm(generation: number): Promise<RawParse> {
  await import(new URL('wasm_exec.js', buildDir).href)
  return startGo(readFileSync(new URL('hsparse.wasm', buildDir)), (error) => {
    const slot = slots.wasm
    if (slot.generation === generation && slot.status.state === 'ready') {
      dispatch('wasm', error === undefined ? { type: 'exited' } : { type: 'exited', error: toError(error) })
    }
  })
}

function load(b: Backend): Promise<RawParse> {
  const slot = slots[b]
  switch (slot.status.state) {
    case 'ready':
      if (slot.raw) return Promise.resolve(slot.raw)
      throw new Error('invariant: ready backend without a parse function')
    case 'loading':
      if (slot.pending) return slot.pending
      throw new Error('invariant: loading backend without a pending load')
    case 'failed':
      return Promise.reject(new ParserUnavailable(`${b} backend failed to load`, { cause: slot.status.error }))
    case 'idle':
    case 'exited': {
      dispatch(b, { type: 'load' })
      const generation = ++slot.generation
      slot.raw = undefined
      slot.pending = (async () => (b === 'native' ? startNative() : startWasm(generation)))().then(
        (raw) => {
          slot.raw = raw
          dispatch(b, { type: 'loaded' })
          return raw
        },
        (e: unknown) => {
          dispatch(b, { type: 'failed', error: toError(e) })
          throw new ParserUnavailable(`${b} backend failed to load`, { cause: e })
        },
      )
      return slot.pending
    }
    default:
      return slot.status satisfies never
  }
}

function requested(): Backend | undefined {
  try {
    const v = process.env.HOOKSHOT_PARSER
    return v === 'native' || v === 'wasm' ? v : undefined
  } catch {
    return undefined // Deno without --allow-env
  }
}

let active: Backend | undefined
// HOOKSHOT_PARSER forces a backend; otherwise native, then wasm when no addon loads here.
async function choose(): Promise<Backend> {
  if (active && slots[active].status.state !== 'failed') return active
  const want = requested()
  if (want) {
    await load(want)
    return (active = want)
  }
  try {
    await load('native')
    return (active = 'native')
  } catch (nativeError) {
    try {
      await load('wasm')
    } catch (wasmError) {
      throw new ParserUnavailable('no backend loads', { cause: new AggregateError([nativeError, wasmError]) })
    }
    return (active = 'wasm')
  }
}

/** The backend parse() uses in this process. */
export async function activeBackend(): Promise<Backend> {
  return choose()
}

/** Snapshot of both backends, for diagnostics: why wasm, when native was expected. */
export function parserStatus(): { active?: Backend; native: BackendState; wasm: BackendState; nativeFile?: string } {
  return { active, native: slots.native.status, wasm: slots.wasm.status, ...(nativeFile ? { nativeFile } : {}) }
}

/** The command as a tree, or null when neither zsh nor bash accepts it. */
export async function parse(text: string, opts: { backend?: Backend } = {}): Promise<Parsed | null> {
  return parseWith(await load(opts.backend ?? (await choose())), text)
}
