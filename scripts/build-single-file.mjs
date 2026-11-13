// Builds the app into one self-contained HTML file: dist/v4-pool-swap.html.
// The JS and CSS are inlined, and dynamic imports are merged into the main bundle, so the file opens
// from disk with no server. Run through `npm run build:single`, which type-checks first.
import { readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const tmpOut = join(root, 'dist', 'single-tmp')
const target = join(root, 'dist', 'v4-pool-swap.html')

await build({
  root,
  logLevel: 'warn',
  build: {
    outDir: tmpOut,
    emptyOutDir: true,
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
})

const html = await readFile(join(tmpOut, 'index.html'), 'utf8')
const scriptTag = /<script type="module" crossorigin src="\/assets\/([^"]+)"><\/script>/
const styleTag = /<link rel="stylesheet" crossorigin href="\/assets\/([^"]+)">/
const scriptFile = html.match(scriptTag)?.[1]
const styleFile = html.match(styleTag)?.[1]
if (!scriptFile || !styleFile) throw new Error('Build output has no single script and stylesheet to inline')

// A literal "</script" or "</style" in the bundle would end the inline tag early, so escape it.
const js = (await readFile(join(tmpOut, 'assets', scriptFile), 'utf8')).replaceAll('</script', '<\\/script')
const css = (await readFile(join(tmpOut, 'assets', styleFile), 'utf8')).replaceAll('</style', '<\\/style')

const single = html
  .replace(scriptTag, () => `<script type="module">\n${js}\n</script>`)
  .replace(styleTag, () => `<style>\n${css}\n</style>`)

await writeFile(target, single)
await rm(tmpOut, { recursive: true, force: true })
console.log(`Wrote single-file build: ${target}`)
