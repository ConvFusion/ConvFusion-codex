#!/usr/bin/env node
import { build } from 'esbuild'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const id = pkg.name

// 协议号缺失时直接失败，避免默认值绕过客户端版本检查。
const protocolSrc = readFileSync(join(root, 'src', 'protocol.ts'), 'utf8')
const protocol = /HOST_PROTOCOL\s*=\s*(\d+)/.exec(protocolSrc)?.[1]
if (!protocol) {
  console.error('build-client: 无法从 src/protocol.ts 读取 HOST_PROTOCOL')
  process.exit(1)
}

const result = await build({
  entryPoints: [join(root, 'src/client/index.tsx')],
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: 'es2022',
  jsx: 'automatic',
  charset: 'utf8',
  define: { __HOST_PROTOCOL__: protocol },
  external: ['react', 'react/jsx-runtime', 'react-dom', '@deepseek-ai/*'],
  loader: { '.svg': 'dataurl' },
  write: false,
  sourcemap: false,
  logLevel: 'warning',
})

const code = result.outputFiles[0].text
const bundle = [
  'window.__ModuleLoader__.load({',
  `\tid: ${JSON.stringify(id)},`,
  '\tfactory: (require) => {',
  '\t\tvar module = { exports: {} };',
  '\t\tvar exports = module.exports;',
  '\t\tObject.defineProperty(exports, Symbol.toStringTag, { value: "Module" });',
  code
    .trim()
    .split('\n')
    .map((line) => (line.length > 0 ? `\t\t${line}` : ''))
    .join('\n'),
  '\t\treturn module.exports;',
  '\t}',
  '});',
  '',
].join('\n')

mkdirSync(join(root, 'lib'), { recursive: true })
writeFileSync(join(root, 'lib/client.js'), bundle)
console.log(
  `client bundle -> lib/client.js (${(bundle.length / 1024).toFixed(1)} KiB, host protocol ${protocol})`,
)
