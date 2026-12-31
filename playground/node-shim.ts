// Stands in for node:fs, node:os and node:process in the browser bundle.
// Every call throws: a default the playground forgot to override must fail, not quietly return nothing.
const missing = (name: string) => (): never => {
  throw new Error(`${name} is not available in the browser`)
}

export const appendFileSync = missing('appendFileSync')
export const mkdirSync = missing('mkdirSync')
export const readFileSync = missing('readFileSync')
export const readdirSync = missing('readdirSync')
export const statSync = missing('statSync')
export const unlinkSync = missing('unlinkSync')
export const homedir = missing('homedir')
export default { env: {}, cwd: missing('process.cwd') }
