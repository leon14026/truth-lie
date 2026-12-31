// Loads the face model and Python, reads the camera, and fakes a face for the demo.
import { FaceLandmarker } from './vendor/vision_bundle.mjs'
import { loadPyodide } from './vendor/pyodide.mjs'

const both = n => [n + 'Left', n + 'Right']
export const NAMES = [
  'browInnerUp', 'cheekPuff', 'jawForward', 'jawLeft', 'jawOpen', 'jawRight', 'mouthClose', 'mouthFunnel', 'mouthLeft',
  'mouthPucker', 'mouthRight', 'mouthRollLower', 'mouthRollUpper', 'mouthShrugLower', 'mouthShrugUpper',
  ...['browDown', 'browOuterUp', 'cheekSquint', 'eyeBlink', 'eyeLookDown', 'eyeLookIn', 'eyeLookOut', 'eyeLookUp', 'eyeSquint',
    'eyeWide', 'mouthDimple', 'mouthFrown', 'mouthLowerDown', 'mouthPress', 'mouthSmile', 'mouthStretch', 'mouthUpperUp', 'noseSneer'].flatMap(both),
]
const at = Object.fromEntries(NAMES.map((n, i) => [n, i]))

// Unpacked sizes, so the progress bar is real.
const FILES = {
  'face_landmarker.task': 3758596, 'vision_wasm_internal.wasm': 9574032,
  'pyodide.asm.wasm': 8645967, 'python_stdlib.zip': 2416866, 'pyodide.asm.js': 1073033,
}
const TOTAL = Object.values(FILES).reduce((a, b) => a + b)

export async function load(progress) {
  let got = 0
  const grab = async name => {
    const r = await fetch('vendor/' + name)
    if (!r.ok) throw new Error(`Could not load ${name} (${r.status})`)
    const parts = []
    for (const reader = r.body.getReader(); ;) {
      const { done, value } = await reader.read()
      if (done) break
      parts.push(value)
      progress(Math.min(0.95, (got += value.length) / TOTAL))
    }
    return new Blob(parts, { type: name.endsWith('.wasm') ? 'application/wasm' : '' })
  }
  const [model, wasm] = await Promise.all(Object.keys(FILES).map(grab))
  const modelAssetBuffer = new Uint8Array(await model.arrayBuffer())
  const files = { wasmLoaderPath: new URL('vendor/vision_wasm_internal.js', location.href).href, wasmBinaryPath: URL.createObjectURL(wasm) }
  const make = delegate => FaceLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetBuffer: modelAssetBuffer.slice(), delegate }, runningMode: 'VIDEO', numFaces: 1,
    outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true,
  })
  const landmarker = await make('GPU').catch(() => make('CPU'))
  const python = await loadPyodide({ indexURL: new URL('vendor/', location.href).href })
  progress(1)
  return { landmarker, python }
}

export function readFace(landmarker, video, ms) {
  const r = landmarker.detectForVideo(video, ms)
  if (!r.faceBlendshapes?.length) return { values: null }
  const values = new Array(NAMES.length).fill(0)
  for (const c of r.faceBlendshapes[0].categories) if (c.categoryName in at) values[at[c.categoryName]] = c.score
  return { values, matrix: Array.from(r.facialTransformationMatrixes[0].data), points: r.faceLandmarks[0] }
}

export const PARTS = {
  brows: [FaceLandmarker.FACE_LANDMARKS_LEFT_EYEBROW, FaceLandmarker.FACE_LANDMARKS_RIGHT_EYEBROW],
  eyes: [FaceLandmarker.FACE_LANDMARKS_LEFT_EYE, FaceLandmarker.FACE_LANDMARKS_RIGHT_EYE],
  mouth: [FaceLandmarker.FACE_LANDMARKS_LIPS],
}

// The demo face: smooth made-up movement. mood is 'show', 'calm' or 'liar'.
export function demoFace(t, mood) {
  const v = new Array(NAMES.length).fill(0)
  const wave = (a, b) => (Math.sin(t * a) * Math.sin(t * b + a) + 1) / 2
  const bump = (every, start, long) => {
    const p = ((t % every) - start) / long
    return p > 0 && p < 1 ? Math.sin(p * Math.PI) ** 0.7 : 0
  }
  const set = (n, x) => { for (const k of n in at ? [n] : both(n)) v[at[k]] = Math.min(1, v[at[k]] + x) }
  for (const n of NAMES) v[at[n]] = 0.03 + 0.03 * wave(1.3 + at[n] % 7 / 5, 2.1)
  set('eyeBlink', bump(3.7, 1, 0.22))
  set('jawOpen', mood === 'show' ? 0.4 * bump(9, 6.5, 1.2) : 0.3 * wave(9, 5.3))
  if (mood !== 'liar') {
    set('mouthSmile', 0.75 * bump(9, 1.5, 2.6))
    set('eyeSquint', 0.4 * bump(9, 1.6, 2.3))
  }
  if (mood !== 'calm') {
    set('mouthShrugLower', 0.55 * bump(4.5, 0.6, 1.1))
    set('mouthPress', 0.6 * bump(4.5, 0.8, 1))
    set('browInnerUp', 0.7 * bump(6, 5, 0.42))
    set('browDown', 0.6 * bump(9, 4.6, 1.2))
    v[at.eyeLookOutLeft] = v[at.eyeLookInRight] = 0.7 * bump(7, 3, 1.3)
  }
  return { values: v, matrix: null }
}
