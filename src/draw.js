// Everything drawn on the two canvases: the masked suspect, the face outline and the chart paper.
import { NAMES } from './face.js'

const INK = '#2b1b4d', RED = '#e4002b', SUN = '#ffcf33'
const at = Object.fromEntries(NAMES.map((n, i) => [n, i]))

export function fit(canvas) {
  const w = canvas.clientWidth, h = canvas.clientHeight, d = Math.min(2, devicePixelRatio || 1)
  if (canvas.width !== Math.round(w * d) || canvas.height !== Math.round(h * d)) {
    canvas.width = Math.round(w * d)
    canvas.height = Math.round(h * d)
  }
  const c = canvas.getContext('2d')
  c.setTransform(d, 0, 0, d, 0, 0)
  c.clearRect(0, 0, w, h)
  return { c, w, h }
}

export function drawSuspect(canvas, v, matrix) {
  const { c, w, h } = fit(canvas)
  const g = n => v[at[n]]
  const s = h / 300
  c.fillStyle = '#2340d9'
  c.fillRect(0, 0, w, h)
  c.font = '500 14px Rubik, sans-serif'
  for (let i = 0; i < 7; i++) { // the line-up wall
    const y = (20 + i * 42) * s
    c.fillStyle = '#4a63e8'
    c.fillRect(0, y, w, 2)
    c.fillText(`${190 - i * 10}`, w - 36, y - 5)
  }
  c.translate(w / 2, h * 0.56)
  c.scale(s, s)
  const shape = (fill, path) => { c.fillStyle = fill; c.beginPath(); path(); c.fill() }
  const line = (width, path, color = INK) => { c.strokeStyle = color; c.lineWidth = width; c.beginPath(); path(); c.stroke() }
  c.lineCap = c.lineJoin = 'round'

  shape(RED, () => { c.moveTo(-135, 150); c.quadraticCurveTo(-120, 92, -40, 88); c.lineTo(40, 88); c.quadraticCurveTo(120, 92, 135, 150) })
  shape('#e97b8c', () => c.roundRect(-27, 60, 54, 44, 14))
  shape('#fffdf5', () => { c.moveTo(-42, 84); c.lineTo(0, 116); c.lineTo(42, 84); c.lineTo(52, 104); c.lineTo(20, 132); c.lineTo(0, 116); c.lineTo(-20, 132); c.lineTo(-52, 104) })
  shape('#e97b8c', () => { c.ellipse(-76, 2, 13, 19, 0, 0, 7); c.ellipse(76, 2, 13, 19, 0, 0, 7) })
  shape('#ff9aa8', () => c.ellipse(0, g('jawOpen') * 6, 76, 88 + g('jawOpen') * 8, 0, 0, 7))
  c.save() // shadow side of the head
  c.beginPath(); c.ellipse(0, g('jawOpen') * 6, 76, 88 + g('jawOpen') * 8, 0, 0, 7); c.clip()
  shape('#f0808f', () => { c.rect(-90, -100, 180, 220); c.ellipse(-16, -8, 78, 98, 0, 0, 7, true) })
  c.restore()

  const yaw = matrix ? Math.atan2(matrix[8], matrix[10]) : 0, pitch = matrix ? Math.asin(Math.max(-1, Math.min(1, -matrix[9]))) : 0
  c.translate(Math.max(-22, Math.min(22, -yaw * 45)), Math.max(-14, Math.min(14, pitch * 35)))

  for (const [side, x] of [['Left', -30], ['Right', 30]]) {
    const o = Math.sign(x)
    const shut = Math.max(0, Math.min(1, g('eyeBlink' + side) * 1.25))
    const tall = Math.max(1.2, (15 + 5 * g('eyeWide' + side) - 6 * g('eyeSquint' + side)) * (1 - shut))
    if (tall < 3) line(4, () => { c.moveTo(x - 16, -8); c.quadraticCurveTo(x, -3, x + 16, -8) })
    else {
      shape('#fffdf5', () => c.ellipse(x, -10, 17, tall, 0, 0, 7))
      c.save()
      c.beginPath(); c.ellipse(x, -10, 17, tall, 0, 0, 7); c.clip()
      const look = (g('eyeLookOut' + side) - g('eyeLookIn' + side)) * o * 13
      shape(INK, () => c.ellipse(x + look, -10 + 9 * (g('eyeLookDown' + side) - g('eyeLookUp' + side)), 7.5, 8.5, 0, 0, 7))
      c.restore()
    }
    const inner = -36 - 15 * g('browInnerUp') + 12 * g('browDown' + side)
    const outer = -34 - 13 * g('browOuterUp' + side) + 3 * g('browDown' + side)
    line(7.5, () => { c.moveTo(o * 13, inner); c.quadraticCurveTo(x, Math.min(inner, outer) - 7, o * 49, outer) })
  }
  line(4, () => { c.moveTo(1, -2); c.quadraticCurveTo(14, 20 - 5 * g('noseSneerLeft'), -3, 20 - 5 * g('noseSneerLeft')) }, '#d85f73')

  const press = (g('mouthPressLeft') + g('mouthPressRight')) / 2, roll = (g('mouthRollLower') + g('mouthRollUpper')) / 2
  const wide = 31 * (1 + 0.25 * (g('mouthSmileLeft') + g('mouthSmileRight')) / 2 + 0.3 * g('mouthStretchLeft') - 0.55 * g('mouthPucker') - 0.3 * g('mouthFunnel') - 0.2 * press)
  const corner = side => 46 - 17 * g('mouthSmile' + side) + 13 * g('mouthFrown' + side)
  const open = 40 * g('jawOpen') + 9 * g('mouthFunnel') + 6 * g('mouthLowerDownLeft')
  const smile = (g('mouthSmileLeft') + g('mouthSmileRight')) / 2, up = 6 * g('mouthShrugLower')
  const lips = () => {
    c.moveTo(-wide, corner('Left'))
    c.quadraticCurveTo(0, 46 + 10 * smile - open * 0.25 - up, wide, corner('Right'))
    c.quadraticCurveTo(0, 46 + 12 * smile + open - up, -wide, corner('Left'))
  }
  if (open > 5) shape('#7a1230', lips)
  line(5.5 - 2.5 * Math.min(1, press + roll), lips)
  if (press > 0.25) line(3, () => { for (const o of [-1, 1]) { c.moveTo(o * (wide + 6), 40); c.quadraticCurveTo(o * (wide + 11), 46, o * (wide + 6), 53) } }, '#d85f73')
  if (g('mouthShrugLower') > 0.2) line(3.5, () => { c.moveTo(-11, 68 - up); c.quadraticCurveTo(0, 60 - up, 11, 68 - up) }, '#d85f73')

  c.setTransform(1, 0, 0, 1, 0, 0)
  const d = canvas.width / w
  c.setTransform(d * s, 0, 0, d * s, d * w / 2, d * h * 0.56) // the hat stays with the head
  shape(INK, () => { c.moveTo(-60, -62); c.quadraticCurveTo(-56, -128, -18, -122); c.quadraticCurveTo(0, -114, 18, -122); c.quadraticCurveTo(56, -128, 60, -62) })
  shape(SUN, () => { c.moveTo(-60, -76); c.quadraticCurveTo(0, -62, 60, -76); c.lineTo(61, -58); c.lineTo(-61, -58) })
  shape(INK, () => c.ellipse(0, -58, 98, 12, 0, 0, 7))
}

export function drawOutline(canvas, video, points, parts, hot) {
  const { c, w, h } = fit(canvas)
  if (!points) return
  const k = Math.max(w / video.videoWidth, h / video.videoHeight)
  const dx = (w - video.videoWidth * k) / 2, dy = (h - video.videoHeight * k) / 2
  const X = p => w - (p.x * video.videoWidth * k + dx), Y = p => p.y * video.videoHeight * k + dy
  c.lineCap = 'round'
  for (const [part, sets] of Object.entries(parts)) {
    c.strokeStyle = hot[part] ? RED : SUN
    c.lineWidth = hot[part] ? 4 : 2
    c.beginPath()
    for (const { start, end } of sets.flat()) {
      c.moveTo(X(points[start]), Y(points[start]))
      c.lineTo(X(points[end]), Y(points[end]))
    }
    c.stroke()
  }
}

export const PENS = [
  ['AU1', 'Brow up', '#2340d9'], ['AU4', 'Brow down', '#d14700'], ['AU12', 'Smile', '#e4002b'],
  ['AU17', 'Chin up', '#2b1b4d'], ['AU24', 'Lips pressed', '#b0126a'], ['AU45', 'Blink', '#006f83'],
]

export class Paper {
  rows = []
  marks = []
  add(t, levels) {
    this.rows.push([t, levels])
    while (this.rows[0][0] < t - 30) this.rows.shift()
  }
  mark(e) {
    this.marks.push(e)
    if (this.marks.length > 40) this.marks.shift()
  }
  draw(canvas, now) {
    const { c, w, h } = fit(canvas)
    const slim = h / PENS.length < 34
    const left = slim ? 138 : 122, speed = w < 500 ? 42 : 64, tip = w - 14, row = h / PENS.length
    const x = t => tip - (now - t) * speed
    c.fillStyle = '#f9c9d0'
    for (let t = Math.ceil((now - w / speed) * 2) / 2; t < now; t += 0.5) c.fillRect(x(t), 0, t % 1 ? 0.5 : 1.5, h)
    for (let i = 0; i <= PENS.length * 2; i++) c.fillRect(0, i * row / 2 - 0.5, w, i % 2 ? 0.5 : 1.5)
    PENS.forEach(([code, name, color], i) => {
      const y = v => (i + 0.86) * row - Math.min(1, v) * row * 0.76
      c.strokeStyle = color
      c.lineWidth = 2
      c.lineJoin = 'round'
      c.beginPath()
      let last
      for (const [t, v] of this.rows) {
        if (x(t) < left - 10) continue
        last === undefined || t - last > 0.4 ? c.moveTo(x(t), y(v[i])) : c.lineTo(x(t), y(v[i]))
        last = t
      }
      c.stroke()
      c.fillStyle = color
      const now_ = this.rows.length ? y(this.rows.at(-1)[1][i]) : y(0)
      c.beginPath(); c.moveTo(tip, now_); c.lineTo(w, now_ - 6); c.lineTo(w, now_ + 6); c.fill()
      c.font = '700 13px Rubik, sans-serif'
      for (const m of this.marks) if (m.code === code && m.flash && x(m.t) > left) c.fillText(`${m.dur.toFixed(1)}s flash`, Math.min(x(m.t) + 8, w - 74), i * row + 14)
      c.fillStyle = '#fffdf5'
      c.fillRect(0, i * row + 2, left - 12, row - 4)
      c.fillStyle = color
      c.fillText(code, 10, (i + 0.5) * row + (slim ? 5 : -2))
      c.font = '500 13px Rubik, sans-serif'
      c.fillText(name, slim ? 50 : 10, (i + 0.5) * row + (slim ? 5 : 13))
    })
  }
}
