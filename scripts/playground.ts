// Builds the browser playground with bun: playground/dist/ is a static site. --serve also serves it on localhost.
import { cp, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

const root = resolve(import.meta.dir, '..')
const { values } = parseArgs({
  options: {
    entry: { type: 'string', default: join(root, 'playground/main.ts') },
    out: { type: 'string', default: join(root, 'playground/dist') },
    serve: { type: 'boolean', default: false },
    port: { type: 'string', default: '8766' },
  },
})
const out = resolve(values.out)

// The engine's I/O is swapped here, so src/ needs no browser code. Any other node: module fails the build.
const swap: Bun.BunPlugin = {
  name: 'browser',
  setup(b) {
    b.onResolve({ filter: /^node:/ }, ({ path }) => {
      if (path === 'node:path') return undefined // bun bundles a pure JS version
      if (['node:fs', 'node:os', 'node:process'].includes(path)) return { path: join(root, 'playground/node-shim.ts') }
      throw new Error(`${path} has no browser version`)
    })
    b.onResolve({ filter: /\/parse\.ts$/ }, ({ importer }) =>
      importer.startsWith(join(root, 'src/')) ? { path: join(root, 'playground/parse.ts') } : undefined)
  },
}

if (out === join(root, 'playground/dist')) await rm(out, { recursive: true, force: true })
const built = await Bun.build({ entrypoints: [resolve(values.entry)], outdir: out, target: 'browser', minify: true, plugins: [swap] })
for (const l of built.logs) console.error(l)
if (!built.success) process.exit(1)
await cp(join(root, 'playground/index.html'), join(out, 'index.html'))
await cp(join(root, 'native/build/hsparse.wasm'), join(out, 'hsparse.wasm'))
console.log(out)

if (values.serve) {
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: Number(values.port),
    routes: Object.fromEntries(['index.html', 'main.js', 'hsparse.wasm'].flatMap((f) => {
      const send = () => new Response(Bun.file(join(out, f)))
      return f === 'index.html' ? [['/', send], [`/${f}`, send]] : [[`/${f}`, send]]
    })),
    fetch: () => new Response('not found', { status: 404 }),
  })
  console.log(server.url.href)
}
