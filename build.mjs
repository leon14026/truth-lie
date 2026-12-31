// Puts the whole site in _site/, including the face model and Python itself,
// so the live page never has to ask another server for anything.
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'

const MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task'
const MODEL_SHA256 = '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff'

rmSync('_site', { recursive: true, force: true })
mkdirSync('_site/vendor', { recursive: true })
cpSync('src', '_site', { recursive: true, filter: f => !f.includes('__pycache__') })

const take = {
  '@mediapipe/tasks-vision': ['vision_bundle.mjs', 'wasm/vision_wasm_internal.js', 'wasm/vision_wasm_internal.wasm'],
  pyodide: ['pyodide.mjs', 'pyodide.asm.js', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json'],
  '@fontsource/bowlby-one': ['files/bowlby-one-latin-400-normal.woff2'],
  '@fontsource-variable/rubik': ['files/rubik-latin-wght-normal.woff2'],
}
for (const [pkg, files] of Object.entries(take))
  for (const f of files) cpSync(`node_modules/${pkg}/${f}`, `_site/vendor/${f.split('/').pop()}`)

mkdirSync('.cache', { recursive: true })
const cached = '.cache/face_landmarker.task'
if (!existsSync(cached)) {
  const r = await fetch(MODEL)
  if (!r.ok) throw new Error(`Face model download failed: ${r.status}`)
  writeFileSync(cached, Buffer.from(await r.arrayBuffer()))
}
const sum = createHash('sha256').update(readFileSync(cached)).digest('hex')
if (sum !== MODEL_SHA256) throw new Error(`Face model is not the expected file (sha256 ${sum})`)
cpSync(cached, '_site/vendor/face_landmarker.task')
console.log('Built _site/')
