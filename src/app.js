// The game: players, rounds, votes and the reveal. The face reading itself is in facs.py.
import { NAMES, PARTS, demoFace, load, readFace } from './face.js'
import { PENS, Paper, drawOutline, drawSuspect } from './draw.js'

const $ = id => document.getElementById(id)
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
const wait = ms => new Promise(r => setTimeout(r, calm ? 0 : ms))
const pick = n => crypto.getRandomValues(new Uint32Array(1))[0] % n

const QUESTIONS = [
  'What is the most trouble you got into at school?', 'What is the worst present you ever pretended to like?',
  'Who was the last person you had a crush on?', 'What did you do the last time you called in sick?',
  'What is the strangest thing you have eaten?', 'When did you last cry, and why?',
  'What is the most embarrassing thing on your phone?', 'Have you ever met someone famous? What happened?',
  'What is the longest you have gone without a shower?', 'What did you break and never own up to?',
  'What is the most money you ever wasted on one thing?', 'What is your worst travel story?',
  'What rumour about you was actually true?', 'What did you want to be when you were ten?',
  'What is the pettiest thing you have done to someone?', 'What is the worst job you have had, even for a day?',
  'What food do you secretly hate that everyone loves?', 'What is the latest you have ever turned up to something important?',
  'What is the weirdest dream you remember?', 'What is a skill you have that nobody here knows about?',
  'What did you last lie to your parents about?', 'What is the worst haircut you have had?',
  'What is the scariest thing that has happened to you at night?', 'What have you kept that belongs to someone else?',
  'Which person in this room would you call from jail, and why?', 'What is the best excuse you ever got away with?',
  'What song do you play when nobody is around?', 'What did you get up to last weekend?',
]
const WARMUP = 'I woke up, found my shoes and left the house. The bus was late, so I walked. I counted four crows, bought a coffee, and got to work a bit early. Nothing else happened.'

const g = { screen: 'setup', mode: 'bluff', players: [], seat: 0, machine: { score: 0, right: 0, played: 0, luck: 0 }, note: '' }
let ready = false, loaded = 0, broken = '', stream = null, demo = false, masked = false, sound = true
let landmarker, python, call, aus = [], original = '', rec = null, clip = 0, mood = 'show', questionsLeft = []
const paper = new Paper()
const video = $('video')
const seat = () => g.players[g.seat]
const py = (name, ...args) => JSON.parse(call(name, JSON.stringify(args)))

// ------------------------------------------------------------------ sound

let audio
function beep(freq, long, type = 'triangle', loud = 0.12, after = 0) {
  if (!sound) return
  audio ??= new AudioContext()
  const t = audio.currentTime + after, o = audio.createOscillator(), v = audio.createGain()
  o.type = type
  o.frequency.value = freq
  v.gain.setValueAtTime(loud, t)
  v.gain.exponentialRampToValueAtTime(0.001, t + long)
  o.connect(v).connect(audio.destination)
  o.start(t)
  o.stop(t + long)
}
const drumroll = () => { for (let i = 0; i < 26; i++) beep(90 + i * 2, 0.09, 'square', 0.03 + i * 0.002, i * 0.055) }
const fanfare = lie => lie ? [220, 165, 110].forEach((f, i) => beep(f, 0.5, 'sawtooth', 0.09, i * 0.16)) : [523, 659, 784].forEach((f, i) => beep(f, 0.4, 'triangle', 0.15, i * 0.1))

// ------------------------------------------------------------ the machine

function dial(x, name = 'Twitch level', lo = 'calm', hi = 'twitchy') {
  $('needle').style.transform = `rotate(${-80 + 160 * x}deg)`
  $('dialname').textContent = name
  $('lo').textContent = lo
  $('hi').textContent = hi
}

function stamp(text, color) {
  const el = $('stamp')
  el.className = 'stamp'
  if (!text) return
  el.innerHTML = `<span style="color:${color}">${esc(text)}</span>`
  void el.offsetWidth
  el.classList.add('on')
}

const PLACE = { brows: ['AU1', 'AU2', 'AU4'], eyes: ['AU5', 'AU7', 'AU45'], mouth: ['AU10', 'AU12', 'AU14', 'AU15', 'AU16', 'AU17', 'AU18', 'AU20', 'AU22', 'AU24', 'AU26', 'AU28'] }
let lastTime = -1, lastFace = null, lastDemo = 0

function tick(ms) {
  requestAnimationFrame(tick)
  const now = ms / 1000
  let got = null
  if (stream) {
    if (video.readyState >= 2 && video.currentTime !== lastTime) {
      lastTime = video.currentTime
      got = readFace(landmarker, video, ms)
    }
  } else if (now - lastDemo > 0.03) {
    lastDemo = now
    got = demoFace(now, mood)
  }
  if (got) use(got, now)
  if (rec) {
    const done = (now - (rec.from ??= now)) / rec.max
    const bar = $('bar')
    if (bar) bar.style.transform = `scaleX(${Math.min(1, done)})`
    const stop = $('stop')
    if (stop && now - rec.from > rec.min) stop.disabled = false
    if (done >= 1) finish()
  }
  paper.draw($('paper'), now)
}

// While Python is loading, the demo trace is drawn straight from the made-up numbers.
const ROUGH = ['browInnerUp', 'browDownLeft', 'mouthSmileLeft', 'mouthShrugLower', 'mouthPressLeft', 'eyeBlinkLeft'].map(n => NAMES.indexOf(n))
const rough = values => ROUGH.map(i => values[i])

function use(got, now) {
  lastFace = got
  let au = null, live = null
  if (ready && !broken) {
    try { live = py('push', now, got.values, got.matrix ?? null) } catch (e) { return pythonBroke(e) }
    au = live.face ? live.au : null
  }
  const level = code => au ? au[aus.findIndex(a => a.code === code)] ?? 0 : 0
  if (au) paper.add(now, PENS.map(([code]) => level(code)))
  else if (got.values && !ready) paper.add(now, rough(got.values))
  for (const e of live?.events ?? []) paper.mark(e)
  if (rec && live?.face && rec.kind === 'answer') dial(live.level)
  const hot = code => level(code) > 0.42
  if (au) $('lamps').childNodes.forEach((li, i) => {
    li.lastChild.style.transform = `scaleX(${au[i]})`
    li.classList.toggle('hot', au[i] > 0.42)
  })
  if (!stream || masked) {
    if (got.values) drawSuspect($('face'), got.values, got.matrix)
  } else drawOutline($('face'), video, got.points, PARTS, Object.fromEntries(Object.entries(PLACE).map(([k, codes]) => [k, codes.some(hot)])))
  $('lamp').textContent = !stream ? 'Demo face' : got.values ? 'Camera live' : 'No face found'
}

// ------------------------------------------------------------------ camera

async function openCamera() {
  if (stream || demo) return true
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('', 'NotSupportedError')
    const s = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' }, audio: false })
    video.srcObject = s
    await video.play()
    stream = s
    s.getVideoTracks()[0].onended = closeCamera
    document.body.classList.add('live')
    $('camoff').hidden = false
    return true
  } catch (e) {
    g.back = g.screen === 'nocam' ? g.back : g.screen
    g.why = {
      NotAllowedError: 'The browser said no to the camera. Allow it for this page (the icon beside the address), then try again.',
      NotFoundError: 'There is no camera on this device.',
      NotReadableError: 'Another app is using the camera. Close it, then try again.',
    }[e.name] ?? 'The camera would not start in this browser.'
    show('nocam')
    return false
  }
}

function closeCamera() {
  stream?.getTracks().forEach(t => t.stop())
  stream = video.srcObject = null
  document.body.classList.remove('live')
  $('camoff').hidden = true
  if (rec) { rec = null; py('begin', seat().name, 'idle'); show(g.screen) }
}

// --------------------------------------------------------------- recording

async function record(kind, max, min) {
  if (!await openCamera()) return
  if (g.screen === 'nocam') return
  stamp()
  dial(0)
  py('begin', seat().name, kind)
  if (demo) mood = kind === 'answer' && isLie() && pick(4) ? 'liar' : 'calm'
  rec = { kind, max, min }
  beep(660, 0.15)
  show(g.screen)
}

const isLie = () => g.mode === 'bluff' ? g.lie === 1 : g.lie === g.clips.length

function finish() {
  const { kind } = rec
  rec = null
  mood = 'show'
  beep(440, 0.2)
  let out
  const id = String(++clip)
  try { out = py('finish', kind === 'answer' ? id : null) } catch (e) { return pythonBroke(e) }
  if (!out.ok) {
    g.note = out.cover < 0.5 ? 'I lost your face for part of that. Sit closer, face the light, and go again.' : 'That was too short to read. Go again.'
    return show(g.screen)
  }
  if (kind === 'warmup') {
    seat().warm = true
    return deal()
  }
  g.clips.push(id)
  dial(0)
  show(g.mode === 'three' && g.clips.length < 3 ? 'answer' : 'vote')
}

// ------------------------------------------------------------------ rounds

function nextQuestion() {
  if (!questionsLeft.length) questionsLeft = [...QUESTIONS]
  g.question = questionsLeft.splice(pick(questionsLeft.length), 1)[0]
}

function deal() {
  g.clips = []
  g.votes = {}
  g.peeked = false
  g.lie = g.mode === 'bluff' ? pick(2) : pick(3) // bluff: 1 is a lie. three: which statement is the lie
  if (g.mode === 'bluff') nextQuestion()
  show('secret')
}

async function reveal() {
  const p = seat(), m = g.machine
  let out, learned
  try {
    if (g.mode === 'bluff') {
      out = py('judge', g.clips[0])
      out.guess = out.says === 'lie' ? 1 : 0
      learned = py('learn', g.clips[0], g.lie === 1)
    } else {
      out = py('judge_set', g.clips)
      out.guess = out.pick
      learned = py('learn_set', g.clips, g.lie)
    }
  } catch (e) { return pythonBroke(e) }
  const right = out.guess === g.lie
  for (const [i, v] of Object.entries(g.votes)) v === g.lie ? g.players[i].score++ : p.score++
  m.played++
  m.luck += g.mode === 'bluff' ? 1 / 2 : 1 / 3
  right ? (m.score++, m.right++) : p.score++
  g.out = { ...out, right, learned }
  show('drum')
  dial(0, 'Suspicion', 'truth', 'lie')
  drumroll()
  for (const x of [0.7, 0.25, 0.8, 0.4]) { dial(x, 'Suspicion', 'truth', 'lie'); await wait(360) }
  dial(g.mode === 'bluff' ? out.suspicion : out.shares[out.pick], 'Suspicion', 'truth', 'lie')
  const lie = g.mode === 'three' || g.lie === 1
  stamp(g.mode === 'three' ? `No. ${g.lie + 1}` : lie ? 'LIE' : 'TRUTH', lie ? '#e4002b' : '#2340d9')
  fanfare(lie)
  show('reveal')
  scores()
  weights()
}

function nextSeat() {
  stamp()
  dial(0)
  g.seat = (g.seat + 1) % g.players.length
  show('seat')
}

// ----------------------------------------------------------------- screens

const choices = () => g.mode === 'bluff' ? [[0, 'Truth'], [1, 'Lie']] : [[0, 'No. 1'], [1, 'No. 2'], [2, 'No. 3']]
const others = () => g.players.map((p, i) => ({ ...p, i })).filter(p => p.i !== g.seat)
const list = a => a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`
const note = () => g.note ? `<p class="warn">${esc(g.note)}</p>` : ''
const recording = label => `<div class="bar" aria-hidden="true"><i id="bar"></i></div>${label ? `<p class="row"><button id="stop" data-do="stop" disabled>${label}</button></p>` : ''}`

const SCREENS = {
  setup: () => `<h2>Who's playing?</h2>
    ${g.players.length ? `<ul class="chips">${g.players.map((p, i) => `<li>${esc(p.name)}<button data-do="drop" data-i="${i}" aria-label="Remove ${esc(p.name)}">×</button></li>`).join('')}</ul>` : ''}
    <form class="row" data-form="add"><input type="text" id="name" maxlength="20" placeholder="Add a name" aria-label="Player name" autocomplete="off"><button class="second">Add</button></form>
    ${note()}
    <fieldset class="modes" aria-label="Game">
      <label><input type="radio" name="mode" value="bluff" ${g.mode === 'bluff' ? 'checked' : ''}><b>Truth or bluff</b>Get a question. A secret card tells you to be honest or make it up.</label>
      <label><input type="radio" name="mode" value="three" ${g.mode === 'three' ? 'checked' : ''}><b>Two truths and a lie</b>Say three things about yourself. The card tells you which one to invent.</label>
    </fieldset>
    <p class="row"><button data-do="play" id="play" ${ready && !broken && g.players.length ? '' : 'disabled'}>Start the game</button><span id="loading">${loading()}</span></p>`,

  nocam: () => `<h2>No camera yet</h2><p>${esc(g.why)}</p>
    <p class="row"><button data-do="retry">Try the camera again</button><button class="second" data-do="demo">Play with the demo face</button></p>
    <p>The demo face is a cartoon with made-up twitches, so you can see how a round goes.</p>`,

  seat: () => rec ? `<h2>Read this out loud</h2><p class="say">${WARMUP}</p>${recording()}` : `<h2>${esc(seat().name)}, take the chair</h2>
    <p>${seat().warm ? 'Your warm-up is saved. Redo it if the light or your seat has changed.' : 'First, a warm-up: read a few dull lines in your normal voice for 14 seconds. The machine learns what your face does when nothing is at stake.'}</p>
    ${note()}
    <p class="row">${seat().warm ? '<button data-do="deal">Deal the card</button><button class="second" data-do="warm">Redo warm-up</button>' : '<button data-do="warm">Start the warm-up</button>'}
    ${g.players.length > 1 ? `<button class="quiet" data-do="skip">Skip ${esc(seat().name)}</button>` : ''}<button class="quiet" data-do="setup">Players and game</button></p>`,

  secret: () => `<h2>${g.mode === 'bluff' ? esc(g.question) : 'Think of three things about yourself'}</h2>
    ${g.mode === 'bluff' ? `<form class="row" data-form="ask"><button type="button" class="quiet" data-do="reroll">Another question</button><input type="text" id="own" maxlength="140" placeholder="Or type your own" aria-label="Your own question" autocomplete="off"><button class="second">Use it</button></form>` : ''}
    <p>${g.players.length > 1 ? 'Everyone else, look away. ' : ''}${esc(seat().name)}, press and hold the card to peek.</p>
    <button class="card" id="card">Hold to peek</button>
    <p class="row"><button data-do="toanswer" id="toanswer" ${g.peeked ? '' : 'disabled'}>I've seen it</button></p>`,

  answer: () => {
    const three = g.mode === 'three', n = g.clips.length + 1
    return `<h2>${three ? `Statement ${n} of 3` : esc(g.question)}</h2>
      <p>${rec ? (three ? 'Say it, and sell it.' : 'Keep talking. Friends, ask follow-ups.') : `Look at the screen, ${esc(seat().name)}. ${three ? 'You have up to 20 seconds.' : 'You have up to 40 seconds, and friends can heckle.'}`}</p>
      ${note()}${rec ? recording(three ? "That's it" : "That's my answer") : `<p class="row"><button data-do="answer">Start answering</button></p>`}`
  },

  vote: () => `<h2>${g.mode === 'bluff' ? `Was ${esc(seat().name)} lying?` : 'Which one was the lie?'}</h2>
    <p>The machine has locked in its guess.${others().length ? ' Your turn.' : ''}</p>
    <div class="votes">${others().map(p => `<div><b>${esc(p.name)}</b>${choices().map(([v, label]) => `<button data-do="vote" data-i="${p.i}" data-v="${v}" aria-pressed="${g.votes[p.i] === v}">${label}</button>`).join('')}</div>`).join('')}</div>
    <p class="row"><button data-do="reveal" ${others().every(p => p.i in g.votes) ? '' : 'disabled'}>Reveal</button></p>`,

  drum: () => '<h2>The machine is thinking</h2>',

  reveal: () => {
    const o = g.out, three = g.mode === 'three', me = esc(seat().name)
    const label = v => choices()[v][1]
    const fooled = others().filter(p => g.votes[p.i] !== g.lie).map(p => esc(p.name)), knew = others().filter(p => g.votes[p.i] === g.lie).map(p => esc(p.name))
    return `<h2>${three ? `Number ${g.lie + 1} was the lie` : g.lie ? `${me} was lying` : `${me} told the truth`}</h2>
      <p class="say">The machine said ${three ? label(o.guess).toLowerCase().replace('no.', 'number') : label(o.guess).toLowerCase()}. ${o.right ? 'It read you right.' : 'You beat it.'}</p>
      ${others().length ? `<p>${[knew.length && `${list(knew)} guessed right.`, fooled.length && `${me} fooled ${list(fooled)}.`].filter(Boolean).join(' ')}</p>` : ''}
      ${three ? `<div class="shares">${o.shares.map((s, i) => `<div class="${i === g.lie ? 'was' : ''}"><span>No. ${i + 1}${i === g.lie ? ', lie' : ''}</span><i style="width:${s * 100}%"></i><b>${Math.round(s * 100)}%</b></div>`).join('')}</div>` : ''}
      ${o.tells.length ? `<div><b>What pulled the needle${three ? ` on No. ${o.pick + 1}` : ''}</b><ul class="verdict">${o.tells.map(t => `<li>${t.label} (${t.code}), ${t.more ? 'more' : 'less'} than ${three ? 'in the other two' : 'in the warm-up'}: <span class="toward ${t.toward}">toward ${t.toward}</span></li>`).join('')}</ul></div>` : '<p>Your face gave it almost nothing to work with. It guessed.</p>'}
      ${o.learned.learned ? `<p>It is learning ${me}: "${o.learned.learned}" (${o.learned.code}) now leans more toward <span class="toward ${o.learned.toward}">${o.learned.toward}</span>.</p>` : ''}
      <p class="row"><button data-do="next">${g.players.length > 1 ? `Next up: ${esc(g.players[(g.seat + 1) % g.players.length].name)}` : 'Go again'}</button><button class="quiet" data-do="setup">Players and game</button></p>`
  },
}

const loading = () => broken || (ready ? (g.players.length ? '' : 'Add at least one player.') : loaded < 0.95 ? `Loading the face reader, ${Math.round(loaded * 100)}%` : 'Starting Python')

function show(screen) {
  const changed = g.screen !== screen
  g.screen = screen
  $('desk').innerHTML = SCREENS[screen]()
  g.note = ''
  if (changed && screen !== 'setup') {
    const h = $('desk').querySelector('h2')
    h.tabIndex = -1
    h.focus({ preventScroll: true })
    const top = document.querySelector('.machine').getBoundingClientRect().top + scrollY
    scrollTo({ top: innerWidth > 820 ? 0 : top - 8, behavior: calm ? 'auto' : 'smooth' })
  }
}

function scores() {
  const m = g.machine
  $('scores').innerHTML = `<h2>Scores</h2><ol>${g.players.map((p, i) => `<li class="${i === g.seat && g.screen !== 'setup' ? 'now' : ''}"><span>${esc(p.name)}</span><b>${p.score}</b></li>`).join('')}<li><span>The machine</span><b>${m.score}</b></li></ol>
    <p>${m.played ? `The machine has ${m.right} right out of ${m.played}. Pure luck would get about ${m.luck.toFixed(1)}.` : 'Spot the lie: 1 point. Fool a friend or the machine: 1 point each.'}</p>${m.played ? '<p><button class="quiet" data-do="reset">Reset scores</button></p>' : ''}`
}

function weights() {
  if (!ready || broken) return
  const sel = $('whose'), was = sel.value
  sel.innerHTML = '<option value="">Starting weights</option>' + g.players.map(p => `<option>${esc(p.name)}</option>`).join('')
  if (g.players.some(p => p.name === was)) sel.value = was
  let rows // the game has no microphone yet, so voice cues stay in the lab
  try { rows = py('table', sel.value || null).filter(r => r.code !== 'voice') } catch (e) { return pythonBroke(e) }
  $('weights').innerHTML = rows.map(r => {
    const x = Math.max(-1, Math.min(1, r.now / 0.35)) * 50
    return `<li><span>${esc(r.label)}<small>${esc(r.code)}, ${r.d === null ? 'no studies, learned only' : r.d === 0 ? 'studies found next to nothing' : `published effect ${r.d.toFixed(2)}`}</small></span><div role="img" aria-label="${r.now.toFixed(2)}"><i style="${x < 0 ? `right:50%;background:var(--truth)` : `left:50%;background:var(--lie)`};width:${Math.abs(x)}%"></i></div></li>`
  }).join('')
}

// ------------------------------------------------------------------ clicks

const ACTIONS = {
  drop: b => { g.players.splice(b.dataset.i, 1); g.seat = 0; show('setup'); scores(); weights() },
  play: async () => { if (await openCamera()) { g.seat %= g.players.length; show('seat'); scores() } },
  retry: async () => { if (await openCamera()) { show(g.back === 'setup' ? 'seat' : g.back); scores() } },
  demo: () => { demo = true; show(g.back === 'setup' ? 'seat' : g.back); scores() },
  setup: () => { stamp(); dial(0); demo = false; show('setup'); scores() },
  warm: () => record('warmup', 14, 14),
  skip: () => { nextSeat(); scores() },
  deal, reroll: () => { nextQuestion(); show('secret') },
  toanswer: () => show('answer'),
  answer: () => g.mode === 'three' ? record('answer', 20, 3) : record('answer', 40, 5),
  stop: finish,
  vote: b => { g.votes[b.dataset.i] = +b.dataset.v; show('vote'); $('desk').querySelector(`[data-i="${b.dataset.i}"][data-v="${b.dataset.v}"]`).focus() },
  reveal, next: () => { nextSeat(); scores() },
  reset: () => { g.players.forEach(p => p.score = 0); g.machine = { score: 0, right: 0, played: 0, luck: 0 }; scores() },
}
document.addEventListener('click', e => { const b = e.target.closest('[data-do]'); if (b && !b.disabled) ACTIONS[b.dataset.do](b) })

document.addEventListener('submit', e => {
  e.preventDefault()
  const box = e.target.querySelector('input'), text = box.value.trim()
  if (!text) return
  if (e.target.dataset.form === 'add') {
    if (g.players.some(p => p.name.toLowerCase() === text.toLowerCase())) g.note = `${text} is already in. Try a nickname.`
    else g.players.push({ name: text, score: 0, warm: false })
    show('setup')
    scores()
    weights()
    $('name').focus()
  } else { g.question = text; show('secret') }
})
document.addEventListener('change', e => { if (e.target.name === 'mode') g.mode = e.target.value })

function peek(on) {
  const card = $('card')
  if (!card) return
  card.classList.toggle('up', on)
  card.innerHTML = !on ? 'Hold to peek' : g.mode === 'three' ? `<b>No. ${g.lie + 1}</b>Make this one the lie.` : g.lie ? '<b>Lie</b>Make something up.' : '<b>Truth</b>Tell it like it was.'
  if (on) { g.peeked = true; $('toanswer').disabled = false }
}
document.addEventListener('pointerdown', e => { if (e.target.closest('#card')) peek(true) })
for (const x of ['pointerup', 'pointercancel', 'blur']) addEventListener(x, () => peek(false))
document.addEventListener('contextmenu', e => { if (e.target.closest?.('#card')) e.preventDefault() })
document.addEventListener('keydown', e => { if (e.target.id === 'card' && [' ', 'Enter'].includes(e.key)) { e.preventDefault(); if (!e.repeat) peek(true) } })
document.addEventListener('keyup', e => { if (e.target.id === 'card') peek(false) })

$('sound').onclick = e => { sound = !sound; e.target.setAttribute('aria-pressed', sound); e.target.textContent = sound ? 'Sound on' : 'Sound off' }
$('mask').onclick = e => { masked = !masked; e.target.setAttribute('aria-pressed', masked); document.body.classList.toggle('masked', masked) }
$('camoff').onclick = closeCamera
$('whose').onchange = weights
const setDrama = () => { const x = +$('drama').value; $('dramaout').textContent = `${x}×`; if (ready && !broken) py('drama', x) }
$('drama').oninput = setDrama

// ------------------------------------------------------------ Python on the page

function startPython(source) {
  const space = python.toPy({ __name__: 'facs' })
  python.runPython(source, { globals: space })
  call = space.get('call')
  aus = py('start', NAMES)
  broken = ''
  $('lamps').innerHTML = aus.map(a => `<li><b>${esc(a.code)}</b>${esc(a.name)}<i></i></li>`).join('')
}

function pythonBroke(e) {
  const last = String(e.message ?? e).trim().split('\n').at(-1)
  rec = null
  broken = 'The Python has an error. Fix it below, or restore the original.'
  $('codemsg').textContent = last
  show('setup')
}

function runSource(source, message) {
  g.players.forEach(p => p.warm = false)
  rec = null
  try {
    startPython(source)
    setDrama()
    weights()
    $('codemsg').textContent = message
    show(g.screen === 'setup' || !g.players.length ? 'setup' : 'seat')
  } catch (e) { pythonBroke(e) }
}
$('run').onclick = () => ready && runSource($('source').value, 'Running your version.')
$('restore').onclick = () => { $('source').value = original; if (ready) runSource(original, 'Back to the original.') }
$('source').onkeydown = e => {
  if (e.key !== 'Tab' || e.shiftKey) return
  e.preventDefault()
  e.target.setRangeText('    ', e.target.selectionStart, e.target.selectionEnd, 'end')
}

// ------------------------------------------------------------------- start

$('ticks').innerHTML = Array.from({ length: 9 }, (_, i) => `<path d="M110 26V34" transform="rotate(${-80 + i * 20} 110 100)"/>`).join('')
dial(0)
setDrama()
show('setup')
scores()
for (let t = performance.now() / 1000, s = t - 20; s < t; s += 0.03) paper.add(s, rough(demoFace(s, mood).values))
requestAnimationFrame(tick)

try {
  const source = fetch('facs.py').then(r => { if (!r.ok) throw new Error('Could not load facs.py'); return r.text() })
  const tools = await load(x => { loaded = x; const el = $('loading'); if (el) el.textContent = loading() })
  ;({ landmarker, python } = tools)
  $('source').value = original = await source
  startPython(original)
  ready = true
  setDrama()
  weights()
} catch (e) {
  console.error(e)
  broken = `The face reader did not load: ${e.message}. Check your connection and reload the page.`
}
if (g.screen === 'setup') {
  const typed = $('name').value, focused = document.activeElement?.id === 'name'
  show('setup')
  $('name').value = typed
  if (focused) $('name').focus()
}
