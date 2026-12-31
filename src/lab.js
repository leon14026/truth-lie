// The accuracy lab: labelled clips in, hit rates out. The maths is in facs.py.
import { NAMES, PARTS, load, readFace } from './face.js'
import { drawOutline } from './draw.js'
import { Ear } from './voice.js'

const $ = id => document.getElementById(id)
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
const say = s => { $('status').textContent = s }
const video = $('video')
const HOW = { both: 'face + voice', face: 'face only', voice: 'voice only', learned: 'learned' }
let call, landmarker, stream, ear, rec = null, id = 0, last = -1, dialled = 0, lie, rows = [], cues = [], aus = [], based = new Set()
const py = (name, ...args) => JSON.parse(call(name, JSON.stringify(args)))
const who = () => $('who').value.trim() || 'p1'

const gauge = (key, label, big) => `<div class="${big ? 'big' : ''}"><svg viewBox="0 0 100 54" aria-hidden="true"><path d="M8 50a42 42 0 0 1 84 0" fill="none" stroke="#ccc" stroke-width="7"/><path d="M50 4v8" stroke="#111"/><path id="n-${key}" d="M50 50V12" stroke="#111" stroke-width="2.5" transform="rotate(0 50 50)"/></svg><b id="v-${key}">–</b>${label}</div>`
function dial(key, x, text) { // x runs from -1 to 1
  $('n-' + key).setAttribute('transform', `rotate(${x * 85} 50 50)`)
  $('v-' + key).textContent = text
}
const num = x => (x >= 0 ? '+' : '') + x.toFixed(2)

// Random, but keeps truths and lies even: a lopsided set makes the hit rate misleading.
function next() {
  const tilt = rows.reduce((n, r) => n + (r.lied ? 1 : -1), 0)
  return tilt ? tilt < 0 : crypto.getRandomValues(new Uint8Array(1))[0] < 128
}
function choose(v = next()) {
  lie = v
  $('next').textContent = lie ? 'LIE' : 'TRUTH'
}
function buttons() {
  $('cam').textContent = stream ? 'Stop camera and mic' : 'Camera and mic'
  $('base').disabled = !stream || !!rec
  $('rec').disabled = !stream || !based.has(who()) || rec?.kind === 'warmup'
  $('rec').textContent = rec?.kind === 'answer' ? 'Stop' : 'Record'
  $('rec').classList.toggle('on', rec?.kind === 'answer')
  $('who').disabled = $('swap').disabled = !!rec
  $('undo').disabled = $('csv').disabled = !rows.length || !!rec
}

function show(x, suspicion) {
  for (const c of cues) dial(c.key, x[c.key], num(x[c.key]))
  dial('suspicion', suspicion * 2 - 1, Math.round(suspicion * 100))
}

function tick(ms) {
  requestAnimationFrame(tick)
  if (!stream || video.readyState < 2 || video.currentTime === last) return
  last = video.currentTime
  const now = ms / 1000, got = readFace(landmarker, video, ms), voice = ear?.read() ?? null
  const live = py('push', now, got.values, got.matrix ?? null, voice)
  drawOutline($('face'), video, got.points, PARTS, {})
  if (live.face) aus.forEach((a, i) => { $('au' + i).textContent = live.au[i].toFixed(2) })
  $('db').textContent = voice ? voice[0].toFixed(0) : 'no mic'
  $('hz').textContent = voice?.[1] ? voice[1].toFixed(0) : '–'
  if (!rec) return
  rec.from ??= now
  const secs = now - rec.from
  say(`${rec.kind === 'warmup' ? 'baseline: talk normally and truthfully about your day' : `recording ${lie ? 'LIE' : 'TRUTH'}`}, ${secs.toFixed(0)} s${live.face ? '' : ', NO FACE'}`)
  if (rec.kind === 'answer' && now - dialled > 0.7) {
    dialled = now
    const p = py('peek')
    if (p) show(p.x, p.suspicion)
  }
  if (secs > (rec.kind === 'warmup' ? 15 : 60)) finish()
}

function begin(kind) {
  py('begin', who(), kind)
  rec = { kind, name: who() }
  buttons()
}

function finish() {
  const { kind, name } = rec, clip = String(++id)
  rec = null
  const out = py('finish', kind === 'answer' ? clip : null)
  if (!out.ok) say(`clip dropped: face seen in ${Math.round(out.cover * 100)}% of ${out.frames} frames. Record again.`)
  else if (kind === 'warmup') {
    based.add(name)
    say(`baseline saved for ${name}${out.voice ? '' : ', but no clear voice: voice will not be scored'}`)
  } else {
    const row = py('bench', clip, lie)
    rows.push(row)
    show(row.x, row.scores.both)
    say(`clip ${rows.length} saved${out.voice ? '' : ', no clear voice heard'}`)
    choose()
    tables()
  }
  buttons()
}

function tables() {
  const pct = x => Math.round(x * 100) + '%', rep = py('report')
  $('acc').innerHTML = Object.entries(HOW).map(([k, name]) => {
    const r = rep[k]
    return `<tr><td>${name}</td><td>${r.right} of ${r.n}</td><td>${r.n ? pct(r.right / r.n) : '–'}</td><td>${r.range ? r.range.map(pct).join(' to ') : '–'}</td><td>${r.lies_caught} of ${r.lies}</td><td>${r.false_alarms} of ${r.truths}</td></tr>`
  }).join('')
  const b = rep.both
  $('verdict').textContent = !b.n ? 'A coin gets 50%. Record at least 30 clips before trusting any number here.'
    : b.range[0] > 0.5 ? 'Face + voice is beating a coin so far.' : b.range[1] < 0.5 ? 'Face + voice is doing worse than a coin.'
    : 'Not distinguishable from a coin yet: the range still includes 50%.'
  $('clips').innerHTML = rows.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.name)}</td><td>${r.lied ? 'lie' : 'truth'}</td>${Object.keys(HOW).map(k => {
    const p = r.scores[k], none = Math.abs(p - 0.5) < 1e-9
    return `<td class="${!none && p > 0.5 !== r.lied ? 'no' : ''}">${none ? 'no call' : (p * 100).toFixed(1) + (p > 0.5 === r.lied ? '' : ' wrong')}</td>`
  }).join('')}</tr>`).reverse().join('')
}

function stopAll() {
  stream?.getTracks().forEach(t => t.stop())
  ear?.close()
  stream = ear = video.srcObject = null
  if (rec) { rec = null; py('begin', who(), 'idle') }
  buttons()
}

$('cam').onclick = async () => {
  if (stream) { stopAll(); return say('camera and mic off') }
  const picture = { width: 640, height: 480, facingMode: 'user' }
  const sound = { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
  const ask = audio => navigator.mediaDevices.getUserMedia({ video: picture, audio })
  try {
    let note = 'ready: record a baseline'
    const s = await ask(sound).catch(() => { note = 'no microphone: scoring the face only'; return ask(false) })
    video.srcObject = s
    await video.play()
    if (s.getAudioTracks().length) ear = new Ear(s)
    stream = s
    say(note)
  } catch (e) { say(`camera did not start (${e.name}). Allow it for this page and try again.`) }
  buttons()
}
$('base').onclick = () => begin('warmup')
$('rec').onclick = () => rec ? finish() : begin('answer')
$('swap').onclick = () => choose(!lie)
$('who').oninput = buttons
$('undo').onclick = () => { py('undo'); rows.pop(); choose(); tables(); buttons(); say('last clip removed') }
$('csv').onclick = () => {
  const cell = v => /^[=+\-@]/.test(v) && isNaN(v) ? `"'${v.replaceAll('"', '""')}"` : `"${String(v).replaceAll('"', '""')}"`
  const keys = cues.map(c => c.key), hows = Object.keys(HOW)
  const lines = [['clip', 'person', 'lied', ...hows, ...keys], ...rows.map((r, i) => [i + 1, r.name, +r.lied, ...hows.map(h => r.scores[h].toFixed(4)), ...keys.map(k => r.x[k].toFixed(4))])]
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([lines.map(l => l.map(cell).join(',')).join('\n')], { type: 'text/csv' }))
  a.download = 'clips.csv'
  a.click()
}

choose()
try {
  const [tools, source] = await Promise.all([load(x => say(`loading ${Math.round(x * 100)}%`)), fetch('facs.py').then(r => r.text())])
  landmarker = tools.landmarker
  const space = tools.python.toPy({ __name__: 'facs' })
  tools.python.runPython(source, { globals: space })
  call = space.get('call')
  aus = py('start', NAMES)
  cues = py('table')
  $('dials').innerHTML = gauge('suspicion', 'suspicion', true) + cues.map(c => gauge(c.key, `${esc(c.label)} ${esc(c.code)}`)).join('')
  $('aus').innerHTML = aus.map((a, i) => `<span>${a.code} ${a.name}<b id="au${i}">–</b></span>`).join('') + '<span>Loudness dB<b id="db">–</b></span><span>Pitch Hz<b id="hz">–</b></span>'
  tables()
  $('cam').disabled = false
  say('ready: turn on the camera and mic')
  requestAnimationFrame(tick)
} catch (e) { console.error(e); say(`did not load: ${e.message}`) }
