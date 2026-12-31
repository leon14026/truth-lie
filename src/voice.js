// Loudness and pitch from the microphone. Nothing is stored here.
export function pitchOf(x, rate) { // autocorrelation: how well the sound matches itself, shifted by one cycle
  const n = x.length >> 1, lo = Math.floor(rate / 400), hi = Math.min(n, Math.ceil(rate / 70))
  const score = new Float32Array(hi + 1)
  let top = 0
  for (let lag = lo; lag <= hi; lag++) {
    let ab = 0, aa = 0, bb = 0
    for (let i = 0; i < n; i++) { const a = x[i], b = x[i + lag]; ab += a * b; aa += a * a; bb += b * b }
    score[lag] = ab / (Math.sqrt(aa * bb) || 1)
    top = Math.max(top, score[lag])
  }
  if (top < 0.6) return null
  for (let lag = lo + 1; lag < hi; lag++) // first strong peak, so octaves are not confused
    if (score[lag] > 0.9 * top && score[lag] >= score[lag - 1] && score[lag] >= score[lag + 1]) return rate / lag
  return null
}

export class Ear {
  constructor(stream) {
    this.audio = new AudioContext()
    this.node = this.audio.createAnalyser()
    this.node.fftSize = 2048
    this.audio.createMediaStreamSource(stream).connect(this.node)
    this.x = new Float32Array(2048)
  }
  read() { // [loudness in dB, pitch in Hz or null]
    this.node.getFloatTimeDomainData(this.x)
    const db = Math.max(-90, 20 * Math.log10(Math.sqrt(this.x.reduce((a, v) => a + v * v, 0) / 2048) || 1e-5))
    return [db, db > -55 ? pitchOf(this.x, this.audio.sampleRate) : null]
  }
  close() { this.audio.close() }
}
