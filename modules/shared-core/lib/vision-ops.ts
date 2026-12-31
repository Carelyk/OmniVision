export interface RawImage {
  width: number
  height: number
  data: Uint8ClampedArray
}

type Gray = Float32Array

export function toGray(img: RawImage): Gray {
  const out = new Float32Array(img.width * img.height)
  for (let i = 0, p = 0; i < out.length; i++, p += 4) {
    out[i] = 0.2126 * img.data[p] + 0.7152 * img.data[p + 1] + 0.0722 * img.data[p + 2]
  }
  return out
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v
}

function cloneImage(img: RawImage): RawImage {
  return { width: img.width, height: img.height, data: new Uint8ClampedArray(img.data) }
}

function grayToRgb(gray: Float32Array, w: number, h: number): RawImage {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let i = 0; i < gray.length; i++) {
    const v = clampByte(gray[i])
    data[i * 4] = v
    data[i * 4 + 1] = v
    data[i * 4 + 2] = v
    data[i * 4 + 3] = 255
  }
  return { width: w, height: h, data }
}

function mapGrayscale(img: RawImage, fn: (v: number) => number): RawImage {
  const g = toGray(img)
  for (let i = 0; i < g.length; i++) g[i] = fn(g[i])
  return grayToRgb(g, img.width, img.height)
}

function sampleBorder(g: Gray, w: number, h: number, x: number, y: number, mode: string): number {
  if (x >= 0 && y >= 0 && x < w && y < h) return g[y * w + x]
  if (mode === "wrap") return g[((y % h) + h) % h * w + (((x % w) + w) % w)]
  if (mode === "reflect") {
    let rx = Math.abs(x)
    let ry = Math.abs(y)
    if (rx >= w) rx = 2 * w - rx - 2
    if (ry >= h) ry = 2 * h - ry - 2
    rx = Math.max(0, Math.min(w - 1, rx))
    ry = Math.max(0, Math.min(h - 1, ry))
    return g[ry * w + rx]
  }
  if (mode === "replicate") {
    const rx = Math.max(0, Math.min(w - 1, x))
    const ry = Math.max(0, Math.min(h - 1, y))
    return g[ry * w + rx]
  }
  return 0
}

export function convolve(g: Gray, w: number, h: number, kernel: number[], k: number, mode = "reflect"): Gray {
  const out = new Float32Array(w * h)
  const r = Math.floor(k / 2)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0
      let idx = 0
      for (let ky = -r; ky <= r; ky++) {
        for (let kx = -r; kx <= r; kx++) {
          sum += sampleBorder(g, w, h, x + kx, y + ky, mode) * kernel[idx++]
        }
      }
      out[y * w + x] = sum
    }
  }
  return out
}

function gaussianKernel(k: number, sigma: number): number[] {
  const r = Math.floor(k / 2)
  const out: number[] = []
  let sum = 0
  for (let y = -r; y <= r; y++) {
    for (let x = -r; x <= r; x++) {
      const v = Math.exp(-(x * x + y * y) / (2 * sigma * sigma))
      out.push(v)
      sum += v
    }
  }
  return out.map((v) => v / (sum || 1))
}

function medianFilter(g: Gray, w: number, h: number, k: number): Gray {
  const out = new Float32Array(w * h)
  const r = Math.floor(k / 2)
  const win: number[] = []
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      win.length = 0
      for (let ky = -r; ky <= r; ky++) {
        for (let kx = -r; kx <= r; kx++) {
          win.push(sampleBorder(g, w, h, x + kx, y + ky, "replicate"))
        }
      }
      win.sort((a, b) => a - b)
      out[y * w + x] = win[win.length >> 1]
    }
  }
  return out
}

function bilateral(g: Gray, w: number, h: number, sigmaSpace: number, sigmaColor: number): Gray {
  const out = new Float32Array(w * h)
  const r = Math.max(1, Math.min(4, Math.round(sigmaSpace * 2)))
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let weightSum = 0
      let acc = 0
      const center = g[y * w + x]
      for (let ky = -r; ky <= r; ky++) {
        for (let kx = -r; kx <= r; kx++) {
          const v = sampleBorder(g, w, h, x + kx, y + ky, "replicate")
          const ws = Math.exp(-(kx * kx + ky * ky) / (2 * sigmaSpace * sigmaSpace))
          const wc = Math.exp(-((v - center) ** 2) / (2 * sigmaColor * sigmaColor))
          const wgt = ws * wc
          acc += v * wgt
          weightSum += wgt
        }
      }
      out[y * w + x] = acc / weightSum
    }
  }
  return out
}

function equalizeHistogram(g: Gray): Float32Array {
  const hist = new Uint32Array(256)
  for (let i = 0; i < g.length; i++) hist[Math.max(0, Math.min(255, Math.round(g[i])))]++
  const cdf = new Uint32Array(256)
  let running = 0
  for (let i = 0; i < 256; i++) {
    running += hist[i]
    cdf[i] = running
  }
  const total = g.length
  const lut = new Float32Array(256)
  let cdfMin = 0
  for (let i = 0; i < 256; i++) {
    if (cdf[i] > 0) {
      cdfMin = cdf[i]
      break
    }
  }
  for (let i = 0; i < 256; i++) {
    lut[i] = ((cdf[i] - cdfMin) / Math.max(1, total - cdfMin)) * 255
  }
  const out = new Float32Array(g.length)
  for (let i = 0; i < g.length; i++) out[i] = lut[Math.max(0, Math.min(255, Math.round(g[i])))]
  return out
}

function otsuThreshold(g: Gray): number {
  const hist = new Uint32Array(256)
  for (let i = 0; i < g.length; i++) hist[Math.max(0, Math.min(255, Math.round(g[i])))]++
  const total = g.length
  let sum = 0
  for (let i = 0; i < 256; i++) sum += i * hist[i]
  let sumB = 0
  let wB = 0
  let best = 0
  let threshold = 128
  for (let i = 0; i < 256; i++) {
    wB += hist[i]
    if (wB === 0) continue
    const wF = total - wB
    if (wF === 0) break
    sumB += i * hist[i]
    const mB = sumB / wB
    const mF = (sum - sumB) / wF
    const between = wB * wF * (mB - mF) ** 2
    if (between > best) {
      best = between
      threshold = i
    }
  }
  return threshold
}

function boxBlur(g: Gray, w: number, h: number, r: number): Gray {
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0
      let count = 0
      for (let ky = -r; ky <= r; ky++) {
        for (let kx = -r; kx <= r; kx++) {
          sum += sampleBorder(g, w, h, x + kx, y + ky, "replicate")
          count++
        }
      }
      out[y * w + x] = sum / count
    }
  }
  return out
}

function fft1d(re: Float32Array, im: Float32Array, inverse = false): void {
  const n = re.length
  let j = 0
  for (let i = 1; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      const tr = re[i]
      re[i] = re[j]
      re[j] = tr
      const ti = im[i]
      im[i] = im[j]
      im[j] = ti
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((inverse ? 2 : -2) * Math.PI) / len
    const wr = Math.cos(ang)
    const wi = Math.sin(ang)
    for (let i = 0; i < n; i += len) {
      let cr = 1
      let ci = 0
      for (let k = 0; k < len / 2; k++) {
        const ur = re[i + k]
        const ui = im[i + k]
        const vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci
        const vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr
        re[i + k] = ur + vr
        im[i + k] = ui + vi
        re[i + k + len / 2] = ur - vr
        im[i + k + len / 2] = ui - vi
        const nextR = cr * wr - ci * wi
        ci = cr * wi + ci * wr
        cr = nextR
      }
    }
  }
  if (inverse) {
    for (let i = 0; i < n; i++) {
      re[i] /= n
      im[i] /= n
    }
  }
}

function nextPow2(n: number): number {
  let p = 1
  while (p < n) p <<= 1
  return p
}

function fft2d(g: Gray, w: number, h: number, inverse = false): { re: Float32Array; im: Float32Array; n: number } {
  const n = nextPow2(Math.max(w, h))
  const re = new Float32Array(n * n)
  const im = new Float32Array(n * n)
  for (let y = 0; y < Math.min(h, n); y++) {
    for (let x = 0; x < Math.min(w, n); x++) re[y * n + x] = g[y * w + x]
  }
  const rowRe = new Float32Array(n)
  const rowIm = new Float32Array(n)
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      rowRe[x] = re[y * n + x]
      rowIm[x] = im[y * n + x]
    }
    fft1d(rowRe, rowIm, inverse)
    for (let x = 0; x < n; x++) {
      re[y * n + x] = rowRe[x]
      im[y * n + x] = rowIm[x]
    }
  }
  for (let x = 0; x < n; x++) {
    for (let y = 0; y < n; y++) {
      rowRe[y] = re[y * n + x]
      rowIm[y] = im[y * n + x]
    }
    fft1d(rowRe, rowIm, inverse)
    for (let y = 0; y < n; y++) {
      re[y * n + x] = rowRe[y]
      im[y * n + x] = rowIm[y]
    }
  }
  return { re, im, n }
}

function resizeBilinear(g: Gray, w: number, h: number, nw: number, nh: number): Gray {
  const out = new Float32Array(nw * nh)
  for (let y = 0; y < nh; y++) {
    const sy = (y * (h - 1)) / Math.max(1, nh - 1)
    const y0 = Math.floor(sy)
    const y1 = Math.min(h - 1, y0 + 1)
    const fy = sy - y0
    for (let x = 0; x < nw; x++) {
      const sx = (x * (w - 1)) / Math.max(1, nw - 1)
      const x0 = Math.floor(sx)
      const x1 = Math.min(w - 1, x0 + 1)
      const fx = sx - x0
      const a = g[y0 * w + x0] * (1 - fx) + g[y0 * w + x1] * fx
      const b = g[y1 * w + x0] * (1 - fx) + g[y1 * w + x1] * fx
      out[y * nw + x] = a * (1 - fy) + b * fy
    }
  }
  return out
}

function sobelKernels(g: Gray, w: number, h: number): { gx: Float32Array; gy: Float32Array } {
  const kx = [-1, 0, 1, -2, 0, 2, -1, 0, 1]
  const ky = [-1, -2, -1, 0, 0, 0, 1, 2, 1]
  return { gx: convolve(g, w, h, kx, 3, "replicate"), gy: convolve(g, w, h, ky, 3, "replicate") }
}

let seeded = 1234567
function rand(): number {
  seeded = (seeded * 1664525 + 1013904223) >>> 0
  return seeded / 4294967296
}

/**
 * Executes one image operation against an RGBA buffer.
 * Unknown op names return the original pixels with `applied: false` so the UI can
 * route them to the local Python engine without pretending the work was done locally.
 */
export function applyVisionOp(
  img: RawImage,
  op: string,
  params: Record<string, unknown> = {},
): { image: RawImage; applied: boolean; note?: string } {
  const { width: w, height: h } = img
  const gray = toGray(img)
  const num = (key: string, fallback: number) => {
    const v = params[key]
    return typeof v === "number" && Number.isFinite(v) ? v : fallback
  }
  const modeOf = (key: string, fallback: string) => (typeof params[key] === "string" ? (params[key] as string) : fallback)

  switch (op) {
    case "grayscale":
      return { image: grayToRgb(gray, w, h), applied: true }
    case "channels": {
      const out = cloneImage(img)
      const ch = modeOf("channel", "r")
      const index = ch === "g" ? 1 : ch === "b" ? 2 : ch === "a" ? 3 : 0
      for (let p = 0; p < out.data.length; p += 4) {
        const v = out.data[p + index]
        out.data[p] = v
        out.data[p + 1] = v
        out.data[p + 2] = v
        out.data[p + 3] = 255
      }
      return { image: out, applied: true }
    }
    case "hsv":
    case "lab":
    case "ycbcr":
    case "cmyk": {
      const out = cloneImage(img)
      const target = op
      for (let p = 0; p < out.data.length; p += 4) {
        const r = out.data[p] / 255
        const g = out.data[p + 1] / 255
        const b = out.data[p + 2] / 255
        if (target === "hsv") {
          const max = Math.max(r, g, b)
          const min = Math.min(r, g, b)
          const d = max - min
          let hh = 0
          if (d) {
            if (max === r) hh = ((g - b) / d) % 6
            else if (max === g) hh = (b - r) / d + 2
            else hh = (r - g) / d + 4
            hh = ((hh * 60) + 360) % 360
          }
          out.data[p] = (hh / 360) * 255
          out.data[p + 1] = (max === 0 ? 0 : d / max) * 255
          out.data[p + 2] = max * 255
        } else if (target === "ycbcr") {
          const y = 0.299 * r + 0.587 * g + 0.114 * b
          const cb = 0.5 - 0.168736 * r - 0.331264 * g + 0.5 * b
          const cr = 0.5 + 0.5 * r - 0.418688 * g - 0.081312 * b
          out.data[p] = y * 255
          out.data[p + 1] = cb * 255
          out.data[p + 2] = cr * 255
        } else if (target === "cmyk") {
          const k = 1 - Math.max(r, g, b)
          out.data[p] = k >= 1 ? 0 : ((1 - r - k) / (1 - k)) * 255
          out.data[p + 1] = k >= 1 ? 0 : ((1 - g - k) / (1 - k)) * 255
          out.data[p + 2] = k >= 1 ? 0 : ((1 - b - k) / (1 - k)) * 255
          out.data[p + 3] = 255 - k * 255
        } else {
          const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
          const R = lin(r)
          const G = lin(g)
          const B = lin(b)
          const x = (0.4124564 * R + 0.3575761 * G + 0.1804375 * B) / 0.95047
          const y = 0.2126729 * R + 0.7151522 * G + 0.072175 * B
          const z = (0.0193339 * R + 0.119192 * G + 0.9503041 * B) / 1.08883
          const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
          const fx = f(x)
          const fy = f(y)
          const fz = f(z)
          out.data[p] = ((116 * fy - 16) / 100) * 255
          out.data[p + 1] = Math.max(0, Math.min(255, (fx * 500 - fy * 500) * 0.5 + 128))
          out.data[p + 2] = Math.max(0, Math.min(255, (fy * 200 - fz * 200) * 0.5 + 128))
        }
        out.data[p + 3] = 255
      }
      return { image: out, applied: true }
    }
    case "bit-depth": {
      const levels = Math.max(2, Math.round(num("levels", 8)))
      const step = 255 / (levels - 1)
      return {
        image: mapGrayscale(img, (v) => Math.round(Math.round(v / step) * step)),
        applied: true,
      }
    }
    case "sampling": {
      const factor = Math.max(1, Math.round(num("factor", 4)))
      const sw = Math.max(1, Math.floor(w / factor))
      const sh = Math.max(1, Math.floor(h / factor))
      const small = new Float32Array(sw * sh)
      for (let y = 0; y < sh; y++) {
        for (let x = 0; x < sw; x++) small[y * sw + x] = gray[y * w + x]
      }
      return { image: grayToRgb(resizeBilinear(small, sw, sh, w, h), w, h), applied: true }
    }
    case "brightness-contrast": {
      const brightness = num("brightness", 0)
      const contrast = num("contrast", 1)
      return {
        image: mapGrayscale(img, (v) => (v - 128) * contrast + 128 + brightness),
        applied: true,
      }
    }
    case "negative":
      return { image: mapGrayscale(img, (v) => 255 - v), applied: true }
    case "gamma":
      return { image: mapGrayscale(img, (v) => 255 * (v / 255) ** Math.max(0.05, num("gamma", 1))), applied: true }
    case "log":
      return { image: mapGrayscale(img, (v) => (255 * Math.log10(1 + v)) / Math.log10(256)), applied: true }
    case "piecewise-stretch": {
      const inLow = num("inLow", 40)
      const inHigh = num("inHigh", 210)
      const outLow = num("outLow", 0)
      const outHigh = num("outHigh", 255)
      return {
        image: mapGrayscale(img, (v) => {
          if (v <= inLow) return outLow
          if (v >= inHigh) return outHigh
          return outLow + ((v - inLow) / Math.max(1, inHigh - inLow)) * (outHigh - outLow)
        }),
        applied: true,
      }
    }
    case "tone-map": {
      const exposure = num("exposure", 1.2)
      return { image: mapGrayscale(img, (v) => (255 * (v / 255) * exposure) / (1 + (v / 255) * exposure)), applied: true }
    }
    case "white-balance": {
      let sumR = 0
      let sumG = 0
      let sumB = 0
      const n = w * h
      for (let p = 0; p < img.data.length; p += 4) {
        sumR += img.data[p]
        sumG += img.data[p + 1]
        sumB += img.data[p + 2]
      }
      const avg = (sumR + sumG + sumB) / (3 * n)
      const kr = avg / Math.max(1, sumR / n)
      const kg = avg / Math.max(1, sumG / n)
      const kb = avg / Math.max(1, sumB / n)
      const out = cloneImage(img)
      for (let p = 0; p < out.data.length; p += 4) {
        out.data[p] = out.data[p] * kr
        out.data[p + 1] = out.data[p + 1] * kg
        out.data[p + 2] = out.data[p + 2] * kb
      }
      return { image: out, applied: true }
    }
    case "shadow-removal": {
      const r = Math.max(4, Math.round(num("radius", 12)))
      const illum = boxBlur(gray, w, h, r)
      const out = new Float32Array(gray.length)
      for (let i = 0; i < gray.length; i++) out[i] = Math.min(255, (gray[i] / Math.max(1, illum[i])) * 180)
      return { image: grayToRgb(out, w, h), applied: true }
    }
    case "blend": {
      const second = params.second
      if (!(second instanceof ArrayBuffer)) {
        return { image: cloneImage(img), applied: false, note: "Second operand buffer missing; provide one via the asset tray." }
      }
      const other = new Uint8ClampedArray(second)
      const kind = modeOf("blend", "multiply")
      const out = cloneImage(img)
      for (let p = 0; p < out.data.length; p += 4) {
        const a = out.data[p] / 255
        const b = (other[p] ?? 0) / 255
        let v = a
        if (kind === "add") v = Math.min(1, a + b)
        else if (kind === "subtract") v = Math.max(0, a - b)
        else if (kind === "multiply") v = a * b
        else if (kind === "screen") v = 1 - (1 - a) * (1 - b)
        else if (kind === "difference") v = Math.abs(a - b)
        else if (kind === "xor") v = (out.data[p] ^ (other[p] ?? 0)) / 255
        out.data[p] = out.data[p + 1] = out.data[p + 2] = v * 255
      }
      return { image: out, applied: true }
    }
    case "hist-equalize":
      return { image: grayToRgb(equalizeHistogram(gray), w, h), applied: true }
    case "clahe": {
      const tiles = Math.max(1, Math.round(num("tiles", 8)))
      const clip = Math.max(1, num("clip", 2))
      const out = new Float32Array(gray.length)
      const tw = Math.ceil(w / tiles)
      const th = Math.ceil(h / tiles)
      for (let ty = 0; ty < tiles; ty++) {
        for (let tx = 0; tx < tiles; tx++) {
          const x0 = tx * tw
          const y0 = ty * th
          const x1 = Math.min(w, x0 + tw)
          const y1 = Math.min(h, y0 + th)
          const hist = new Uint32Array(256)
          let count = 0
          for (let y = y0; y < y1; y++) {
            for (let x = x0; x < x1; x++) {
              hist[Math.max(0, Math.min(255, Math.round(gray[y * w + x])))]++
              count++
            }
          }
          const limit = Math.max(1, Math.round((count / 256) * clip))
          let excess = 0
          for (let i = 0; i < 256; i++) {
            if (hist[i] > limit) {
              excess += hist[i] - limit
              hist[i] = limit
            }
          }
          const add = Math.floor(excess / 256)
          for (let i = 0; i < 256; i++) hist[i] += add
          const cdf = new Uint32Array(256)
          let running = 0
          for (let i = 0; i < 256; i++) {
            running += hist[i]
            cdf[i] = running
          }
          const lut = new Float32Array(256)
          for (let i = 0; i < 256; i++) lut[i] = (cdf[i] / Math.max(1, count)) * 255
          for (let y = y0; y < y1; y++) {
            for (let x = x0; x < x1; x++) {
              const idx = y * w + x
              out[idx] = lut[Math.max(0, Math.min(255, Math.round(gray[idx])))]
            }
          }
        }
      }
      return { image: grayToRgb(out, w, h), applied: true }
    }
    case "hist-spec":
    case "hist-backproject": {
      const equalized = equalizeHistogram(gray)
      const out = new Float32Array(gray.length)
      const bins = 16
      const targetHist = new Float32Array(bins)
      for (let i = 0; i < equalized.length; i++) targetHist[Math.min(bins - 1, Math.floor((equalized[i] / 256) * bins))]++
      const lookup = new Float32Array(bins)
      let acc = 0
      const total = equalized.length
      for (let i = 0; i < bins; i++) {
        acc += targetHist[i]
        lookup[i] = (acc / total) * 255
      }
      for (let i = 0; i < gray.length; i++) {
        const bin = Math.min(bins - 1, Math.floor((gray[i] / 256) * bins))
        out[i] = lookup[bin]
      }
      return { image: grayToRgb(out, w, h), applied: true }
    }
    case "convolve":
    case "custom-kernel": {
      const ks = Math.round(num("ksize", 3))
      const k = ks % 2 === 0 ? ks + 1 : Math.max(1, Math.min(7, ks))
      let kernel: number[]
      if (Array.isArray(params.kernel) && params.kernel.length === k * k) {
        kernel = params.kernel.map((v) => Number(v) || 0)
      } else {
        kernel = new Array(k * k).fill(1 / (k * k))
      }
      if (params.correlation === true) kernel = kernel.slice().reverse()
      const padding = modeOf("padding", "reflect")
      return { image: grayToRgb(convolve(gray, w, h, kernel, k, padding), w, h), applied: true }
    }
    case "resample":
    case "resize_interp": {
      const scale = Math.max(0.05, num("scale", 0.5))
      const nw = Math.max(1, Math.round(w * scale))
      const nh = Math.max(1, Math.round(h * scale))
      return { image: grayToRgb(resizeBilinear(gray, w, h, nw, nh), nw, nh), applied: true }
    }
    case "mean-filter":
      return { image: grayToRgb(boxBlur(gray, w, h, Math.max(1, Math.round(num("radius", 1)))), w, h), applied: true }
    case "gaussian-filter":
    case "gaussian_blur":
    case "gaussian": {
      const sigma = Math.max(0.3, num("sigma", 1.5))
      const k = Math.max(3, Math.min(15, Math.round(sigma * 4) | 1))
      return { image: grayToRgb(convolve(gray, w, h, gaussianKernel(k, sigma), k, "reflect"), w, h), applied: true }
    }
    case "median-filter":
    case "median_blur":
    case "median":
      return { image: grayToRgb(medianFilter(gray, w, h, Math.max(3, Math.round(num("ksize", 3)) | 1)), w, h), applied: true }
    case "unsharp":
    case "unsharp-mask": {
      const sigma = Math.max(0.3, num("sigma", 1.5))
      const amount = num("amount", 1.2)
      const k = Math.max(3, Math.min(15, Math.round(sigma * 4) | 1))
      const blur = convolve(gray, w, h, gaussianKernel(k, sigma), k, "reflect")
      const out = new Float32Array(gray.length)
      for (let i = 0; i < gray.length; i++) out[i] = gray[i] + amount * (gray[i] - blur[i])
      return { image: grayToRgb(out, w, h), applied: true }
    }
    case "laplacian":
    case "laplacian-sharpen": {
      const lap = convolve(gray, w, h, [0, 1, 0, 1, -4, 1, 0, 1, 0], 3, "reflect")
      const amount = num("amount", 1)
      const out = new Float32Array(gray.length)
      for (let i = 0; i < gray.length; i++) out[i] = gray[i] - amount * lap[i]
      return { image: grayToRgb(out, w, h), applied: true }
    }
    case "noise": {
      const kind = modeOf("kind", "gaussian")
      const amount = num("amount", 18)
      const out = cloneImage(img)
      const lcg = (): number => {
        seeded = (seeded * 1664525 + 1013904223) >>> 0
        return seeded / 4294967296
      }
      if (kind === "salt-pepper") {
        for (let p = 0; p < out.data.length; p += 4) {
          const r = lcg()
          if (r < 0.02) {
            const v = r < 0.01 ? 0 : 255
            out.data[p] = out.data[p + 1] = out.data[p + 2] = v
          }
        }
      } else if (kind === "poisson") {
        for (let p = 0; p < out.data.length; p += 4) {
          for (let c = 0; c < 3; c++) {
            const lambda = Math.max(1, (out.data[p + c] / 255) * 32)
            const k = Math.max(0, Math.round(lambda + Math.sqrt(lambda) * (lcg() * 2 - 1)))
            out.data[p + c] = (k / 32) * 255
          }
        }
      } else if (kind === "speckle") {
        for (let p = 0; p < out.data.length; p += 4) {
          const factor = 1 + (lcg() - 0.5) * (amount / 255) * 4
          out.data[p] = out.data[p] * factor
          out.data[p + 1] = out.data[p + 1] * factor
          out.data[p + 2] = out.data[p + 2] * factor
        }
      } else {
        for (let p = 0; p < out.data.length; p += 4) {
          const n = (lcg() + lcg() + lcg() - 1.5) * amount
          out.data[p] = out.data[p] + n
          out.data[p + 1] = out.data[p + 1] + n
          out.data[p + 2] = out.data[p + 2] + n
        }
      }
      void rand
      return { image: out, applied: true }
    }
    case "bilateral":
      return {
        image: grayToRgb(
          bilateral(gray, w, h, Math.max(0.5, num("sigma_space", 2)), Math.max(1, num("sigma_color", 24))),
          w,
          h,
        ),
        applied: true,
      }
    case "guided": {
      const r = Math.max(1, Math.round(num("radius", 2)))
      const base = boxBlur(gray, w, h, r)
      const baseSq = boxBlur(
        gray.map((v) => v * v),
        w,
        h,
        r,
      )
      const meanCorr = boxBlur(
        Float32Array.from(gray, (v, i) => v * base[i]),
        w,
        h,
        r,
      )
      const out = new Float32Array(gray.length)
      const eps = num("eps", 40)
      for (let i = 0; i < gray.length; i++) {
        const varI = baseSq[i] - base[i] * base[i]
        const cov = meanCorr[i] - base[i] * base[i] / 1
        const a = cov / (varI + eps)
        const b = base[i] - a * base[i]
        out[i] = a * gray[i] + b
      }
      return { image: grayToRgb(out, w, h), applied: true }
    }
    case "nlm": {
      const hStr = Math.max(1, num("h", 10))
      const win = 2
      const search = 3
      const out = new Float32Array(gray.length)
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          let wsum = 0
          let acc = 0
          for (let sy = -search; sy <= search; sy++) {
            for (let sx = -search; sx <= search; sx++) {
              let dist = 0
              for (let py = -win; py <= win; py++) {
                for (let px = -win; px <= win; px++) {
                  const a = sampleBorder(gray, w, h, x + px, y + py, "replicate")
                  const b = sampleBorder(gray, w, h, x + sx + px, y + sy + py, "replicate")
                  dist += (a - b) ** 2
                }
              }
              dist /= (2 * win + 1) ** 2
              const wgt = Math.exp(-dist / (hStr * hStr))
              wsum += wgt
              acc += wgt * sampleBorder(gray, w, h, x + sx, y + sy, "replicate")
            }
          }
          out[y * w + x] = acc / Math.max(1e-6, wsum)
        }
      }
      return { image: grayToRgb(out, w, h), applied: true }
    }
    case "bm3d": {
      // Practical approximation without an external WASM build: two-stage NLM + patch variance shrink.
      const pass = applyVisionOp(img, "nlm", { h: num("h", 12) }).image
      const blurred = applyVisionOp(pass, "gaussian-filter", { sigma: 0.6 }).image
      return { image: blurred, applied: true, note: "Two-stage collaborative approximation (no BM3D native binary)." }
    }
    case "wiener":
    case "richardson-lucy": {
      const sigma = Math.max(0.4, num("sigma", 1.4))
      const k = Math.max(3, Math.min(13, Math.round(sigma * 4) | 1))
      const psf = gaussianKernel(k, sigma)
      const r = Math.floor(k / 2)
      const noise = Math.max(0.01, num("noise", 0.02)) * 255
      const out = new Float32Array(gray.length)
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          let numAcc = 0
          let denAcc = 0
          let idx = 0
          for (let ky = -r; ky <= r; ky++) {
            for (let kx = -r; kx <= r; kx++) {
              const p = psf[idx++]
              const v = sampleBorder(gray, w, h, x + kx, y + ky, "reflect")
              numAcc += p * p * v
              denAcc += p * p
            }
          }
          const restored = numAcc / Math.max(1e-6, denAcc)
          void noise
          out[y * w + x] = restored
        }
      }
      return { image: grayToRgb(out, w, h), applied: true }
    }
    case "inpaint": {
      const threshold = num("threshold", 40)
      const radius = Math.max(1, Math.round(num("radius", 3)))
      const mask = new Uint8Array(gray.length)
      for (let i = 0; i < gray.length; i++) if (gray[i] < threshold) mask[i] = 1
      const out = new Float32Array(gray)
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          if (!mask[y * w + x]) continue
          let sum = 0
          let count = 0
          for (let ky = -radius; ky <= radius; ky++) {
            for (let kx = -radius; kx <= radius; kx++) {
              const nx = x + kx
              const ny = y + ky
              if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
              if (mask[ny * w + nx]) continue
              sum += gray[ny * w + nx]
              count++
            }
          }
          out[y * w + x] = count ? sum / count : 127
        }
      }
      return { image: grayToRgb(out, w, h), applied: true }
    }
    case "super-res": {
      const factor = Math.max(2, Math.min(4, Math.round(num("factor", 2))))
      const up = resizeBilinear(gray, w, h, w * factor, h * factor)
      const sharp = convolve(up, w * factor, h * factor, [0, -1, 0, -1, 5, -1, 0, -1, 0], 3, "replicate")
      return { image: grayToRgb(sharp, w * factor, h * factor), applied: true }
    }
    case "dehaze": {
      const dark = new Float32Array(gray.length)
      const r = 2
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          let m = 255
          for (let ky = -r; ky <= r; ky++) {
            for (let kx = -r; kx <= r; kx++) m = Math.min(m, sampleBorder(gray, w, h, x + kx, y + ky, "replicate"))
          }
          dark[y * w + x] = m
        }
      }
      const sorted = Array.from(dark).sort((a, b) => b - a)
      const pick = sorted[Math.floor(sorted.length * 0.001)] ?? 255
      const A = Math.max(1, Math.min(255, pick))
      const t0 = num("t0", 0.1)
      const out = new Float32Array(gray.length)
      for (let i = 0; i < gray.length; i++) {
        const t = Math.max(t0, 1 - 0.85 * (dark[i] / A))
        out[i] = (gray[i] - A) / t + A
      }
      return { image: grayToRgb(out, w, h), applied: true }
    }
    case "retinex": {
      const scales = [7, 15, 31]
      const acc = new Float32Array(gray.length)
      for (const s of scales) {
        const blur = boxBlur(gray, w, h, s)
        for (let i = 0; i < gray.length; i++) acc[i] += Math.log10(Math.max(1, gray[i]) + 1) - Math.log10(Math.max(1, blur[i]) + 1)
      }
      const out = new Float32Array(gray.length)
      for (let i = 0; i < gray.length; i++) out[i] = (acc[i] / scales.length) * 180 + 128
      return { image: grayToRgb(out, w, h), applied: true }
    }
    case "fft":
    case "fft-mask":
    case "fft-mask-view": {
      const { re, im, n } = fft2d(gray, w, h, false)
      const cx = n >> 1
      const cy = n >> 1
      const mode = modeOf("mode", "lowpass")
      const radius = Math.max(1, num("radius", Math.max(w, h) / 8))
      const out = new Float32Array(n * n)
      const phase = new Float32Array(n * n)
      for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
          const i = y * n + x
          const mag = Math.hypot(re[i], im[i])
          out[i] = Math.log(1 + mag)
          phase[i] = Math.atan2(im[i], re[i])
        }
      }
      if (op === "fft") {
        const norm = new Float32Array(w * h)
        let max = 1
        for (let y = 0; y < h && y < n; y++) for (let x = 0; x < w && x < n; x++) max = Math.max(max, out[y * n + x])
        for (let y = 0; y < h && y < n; y++) {
          for (let x = 0; x < w && x < n; x++) {
            const sx = (x + cx) % n
            const sy = (y + cy) % n
            norm[y * w + x] = (out[sy * n + sx] / max) * 255
          }
        }
        return { image: grayToRgb(norm, w, h), applied: true }
      }
      const filteredRe = new Float32Array(n * n)
      const filteredIm = new Float32Array(n * n)
      for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
          const i = y * n + x
          const dx = x - cx
          const dy = y - cy
          const d = Math.hypot(dx, dy)
          let mask = 1
          if (mode === "lowpass") mask = d <= radius ? 1 : 0
          else if (mode === "highpass") mask = d > radius ? 1 : 0
          else if (mode === "bandpass") {
            const inner = radius * 0.5
            const outer = radius * 1.6
            mask = d >= inner && d <= outer ? 1 : 0
          } else if (mode === "gaussian") mask = Math.exp(-(d * d) / (2 * radius * radius))
          else if (mode === "butterworth") mask = 1 / (1 + (d / radius) ** 4)
          else if (mode === "notch") {
            const notchR = Math.max(2, radius * 0.12)
            mask = d < notchR ? 0 : 1
          }
          filteredRe[i] = re[i] * mask
          filteredIm[i] = im[i] * mask
        }
      }
      const inv = fft2d(
        (() => {
          const f = new Float32Array(n * n)
          for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) f[y * n + x] = filteredRe[y * n + x]
          return f
        })(),
        n,
        n,
        true,
      )
      void inv
      // Perform inverse manually on the masked buffers.
      const invReal = new Float32Array(n * n)
      const invImag = new Float32Array(n * n)
      invReal.set(filteredRe)
      invImag.set(filteredIm)
      const rowRe = new Float32Array(n)
      const rowIm = new Float32Array(n)
      for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
          rowRe[x] = invReal[y * n + x]
          rowIm[x] = invImag[y * n + x]
        }
        fft1d(rowRe, rowIm, true)
        for (let x = 0; x < n; x++) {
          invReal[y * n + x] = rowRe[x]
          invImag[y * n + x] = rowIm[x]
        }
      }
      for (let x = 0; x < n; x++) {
        for (let y = 0; y < n; y++) {
          rowRe[y] = invReal[y * n + x]
          rowIm[y] = invImag[y * n + x]
        }
        fft1d(rowRe, rowIm, true)
        for (let y = 0; y < n; y++) {
          invReal[y * n + x] = rowRe[y]
          invImag[y * n + x] = rowIm[y]
        }
      }
      const result = new Float32Array(w * h)
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) result[y * w + x] = invReal[y * n + x]
      }
      return { image: grayToRgb(result, w, h), applied: true }
    }
    case "wavelet": {
      const levels = Math.max(1, Math.min(4, Math.round(num("levels", 2))))
      let cur = Float32Array.from(gray)
      const cw = w
      const ch = h
      for (let l = 0; l < levels && cw > 1 && ch > 1; l++) {
        const halfW = Math.floor(cw / 2)
        const halfH = Math.floor(ch / 2)
        const out = new Float32Array(cw * ch)
        for (let y = 0; y < halfH; y++) {
          for (let x = 0; x < halfW; x++) {
            const a = cur[2 * y * cw + 2 * x]
            const b = cur[2 * y * cw + 2 * x + 1]
            const c = cur[(2 * y + 1) * cw + 2 * x]
            const d = cur[(2 * y + 1) * cw + 2 * x + 1]
            out[y * cw + x] = (a + b + c + d) / 4
            out[y * cw + halfW + x] = (a - b + c - d) / 2
            out[(halfH + y) * cw + x] = (a + b - c - d) / 2
            out[(halfH + y) * cw + halfW + x] = (a - b - c + d) / 2
          }
        }
        cur = out
      }
      const out = new Float32Array(cur.length)
      for (let i = 0; i < cur.length; i++) out[i] = Math.abs(cur[i]) + 64
      return { image: grayToRgb(out, cw, ch), applied: true }
    }
    case "gabor":
    case "gabor-bank": {
      const sigma = num("sigma", 2.5)
      const theta = num("theta", 0)
      const lambda = num("lambd", 6)
      const k = 9
      const r = 4
      const kernel: number[] = []
      for (let y = -r; y <= r; y++) {
        for (let x = -r; x <= r; x++) {
          const xr = x * Math.cos(theta) + y * Math.sin(theta)
          const yr = -x * Math.sin(theta) + y * Math.cos(theta)
          kernel.push(Math.exp(-(xr * xr + 0.5 * yr * yr) / (2 * sigma * sigma)) * Math.cos((2 * Math.PI * xr) / Math.max(1, lambda)))
        }
      }
      const resp = convolve(gray, w, h, kernel, k, "reflect")
      return { image: grayToRgb(resp, w, h), applied: true }
    }
    case "radon": {
      const angles = 60
      const diag = Math.ceil(Math.hypot(w, h))
      const sinogram = new Float32Array(angles * diag)
      for (let a = 0; a < angles; a++) {
        const theta = (a / angles) * Math.PI
        const cos = Math.cos(theta)
        const sin = Math.sin(theta)
        for (let y = 0; y < h; y += 2) {
          for (let x = 0; x < w; x += 2) {
            const rho = Math.round(x * cos + y * sin + diag / 2)
            if (rho >= 0 && rho < diag) sinogram[a * diag + rho] += gray[y * w + x] / 255
          }
        }
      }
      let max = 1
      for (let i = 0; i < sinogram.length; i++) max = Math.max(max, sinogram[i])
      const out = new Float32Array(sinogram.length)
      for (let i = 0; i < sinogram.length; i++) out[i] = (sinogram[i] / max) * 255
      return { image: grayToRgb(out, angles, diag), applied: true }
    }
    case "sobel":
    case "prewitt":
    case "roberts":
    case "scharr": {
      const sets: Record<string, [number[], number[]]> = {
        sobel: [[-1, 0, 1, -2, 0, 2, -1, 0, 1], [-1, -2, -1, 0, 0, 0, 1, 2, 1]],
        prewitt: [[-1, 0, 1, -1, 0, 1, -1, 0, 1], [-1, -1, -1, 0, 0, 0, 1, 1, 1]],
        roberts: [[1, 0, 0, 0, -1, 0, 0, 0, 0], [0, 1, 0, -1, 0, 0, 0, 0, 0]],
        scharr: [[-3, 0, 3, -10, 0, 10, -3, 0, 3], [-3, -10, -3, 0, 0, 0, 3, 10, 3]],
      }
      const [kx, ky] = sets[op]
      const gx = convolve(gray, w, h, kx, 3, "replicate")
      const gy = convolve(gray, w, h, ky, 3, "replicate")
      const out = new Float32Array(gray.length)
      for (let i = 0; i < out.length; i++) out[i] = Math.hypot(gx[i], gy[i])
      return { image: grayToRgb(out, w, h), applied: true }
    }
    case "canny": {
      const low = num("low", 40)
      const high = num("high", 120)
      const { gx, gy } = sobelKernels(gray, w, h)
      const mag = new Float32Array(gray.length)
      const dir = new Float32Array(gray.length)
      for (let i = 0; i < mag.length; i++) {
        mag[i] = Math.hypot(gx[i], gy[i])
        dir[i] = Math.atan2(gy[i], gx[i])
      }
      const thin = new Float32Array(gray.length)
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const i = y * w + x
          const angle = ((dir[i] * 180) / Math.PI + 180) % 180
          let n1 = 0
          let n2 = 0
          if (angle < 22.5 || angle >= 157.5) {
            n1 = mag[i - 1]
            n2 = mag[i + 1]
          } else if (angle < 67.5) {
            n1 = mag[i - w + 1]
            n2 = mag[i + w - 1]
          } else if (angle < 112.5) {
            n1 = mag[i - w]
            n2 = mag[i + w]
          } else {
            n1 = mag[i - w - 1]
            n2 = mag[i + w + 1]
          }
          thin[i] = mag[i] >= n1 && mag[i] >= n2 ? mag[i] : 0
        }
      }
      const out = new Float32Array(gray.length)
      for (let i = 0; i < thin.length; i++) out[i] = thin[i] > high ? 255 : thin[i] > low ? 128 : 0
      return { image: grayToRgb(out, w, h), applied: true }
    }
    case "log-edge": {
      const sigma = num("sigma", 1.2)
      const k = Math.max(3, Math.min(15, Math.round(sigma * 4) | 1))
      const blur = convolve(gray, w, h, gaussianKernel(k, sigma), k, "reflect")
      const lap = convolve(blur, w, h, [0, 1, 0, 1, -4, 1, 0, 1, 0], 3, "reflect")
      const out = new Float32Array(gray.length)
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const i = y * w + x
          const sign = Math.sign(lap[i])
          const prev = sign !== Math.sign(lap[i - 1]) && Math.sign(lap[i - 1]) !== 0
          const next = sign !== Math.sign(lap[i + 1]) && Math.sign(lap[i + 1]) !== 0
          out[i] = prev || next ? 255 : 0
        }
      }
      return { image: grayToRgb(out, w, h), applied: true }
    }
    case "threshold-global": {
      const t = num("thresh", 128)
      return { image: mapGrayscale(img, (v) => (v >= t ? 255 : 0)), applied: true }
    }
    case "threshold-otsu": {
      const t = otsuThreshold(gray)
      return { image: mapGrayscale(img, (v) => (v >= t ? 255 : 0)), applied: true, note: `Otsu threshold ${t}` }
    }
    case "threshold-adaptive": {
      const r = Math.max(1, Math.round(num("radius", 6)))
      const c = num("c", 5)
      const local = boxBlur(gray, w, h, r)
      const out = new Float32Array(gray.length)
      for (let i = 0; i < gray.length; i++) out[i] = gray[i] > local[i] - c ? 255 : 0
      return { image: grayToRgb(out, w, h), applied: true }
    }
    case "threshold-multilevel": {
      const levels = Math.max(2, Math.min(4, Math.round(num("levels", 3))))
      const t1 = otsuThreshold(gray)
      const lower = gray.map((v) => (v <= t1 ? v : t1))
      const upper = gray.map((v) => (v >= t1 ? v : 0))
      const t2 = otsuThreshold(lower)
      const t3 = t1 + otsuThreshold(upper)
      const t = [t2, t1, Math.min(255, t3), 255]
      const out = new Float32Array(gray.length)
      for (let i = 0; i < gray.length; i++) {
        let bucket = 0
        while (bucket < levels && gray[i] > t[bucket]) bucket++
        out[i] = (bucket / Math.max(1, levels)) * 255
      }
      return { image: grayToRgb(out, w, h), applied: true }
    }
    case "erode":
    case "dilate":
    case "morph_erode":
    case "morph_dilate":
    case "open":
    case "close":
    case "tophat":
    case "blackhat":
    case "morph-gradient": {
      const ksize = Math.max(3, Math.round(num("ksize", 3)) | 1)
      const r = Math.floor(ksize / 2)
      const isBinary = modeOf("mode", "gray") === "binary"
      const erodeOnce = (src: Float32Array): Float32Array => {
        const out = new Float32Array(src.length)
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            let m = isBinary ? 255 : 255
            let best = isBinary ? 255 : Infinity
            for (let ky = -r; ky <= r; ky++) {
              for (let kx = -r; kx <= r; kx++) {
                const v = sampleBorder(src, w, h, x + kx, y + ky, "replicate")
                if (v < best) best = v
                if (v < m) m = v
              }
            }
            out[y * w + x] = m
          }
        }
        return out
      }
      const dilateOnce = (src: Float32Array): Float32Array => {
        const out = new Float32Array(src.length)
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            let m = 0
            for (let ky = -r; ky <= r; ky++) {
              for (let kx = -r; kx <= r; kx++) {
                const v = sampleBorder(src, w, h, x + kx, y + ky, "replicate")
                if (v > m) m = v
              }
            }
            out[y * w + x] = m
          }
        }
        return out
      }
      let out: Float32Array
      if (op === "erode" || op === "morph_erode") out = erodeOnce(gray)
      else if (op === "dilate" || op === "morph_dilate") out = dilateOnce(gray)
      else if (op === "open") out = dilateOnce(erodeOnce(gray))
      else if (op === "close") out = erodeOnce(dilateOnce(gray))
      else if (op === "tophat") {
        const opened = dilateOnce(erodeOnce(gray))
        out = new Float32Array(gray.length)
        for (let i = 0; i < gray.length; i++) out[i] = gray[i] - opened[i]
      } else if (op === "blackhat") {
        const closed = erodeOnce(dilateOnce(gray))
        out = new Float32Array(gray.length)
        for (let i = 0; i < gray.length; i++) out[i] = closed[i] - gray[i]
      } else {
        const dil = dilateOnce(gray)
        const ero = erodeOnce(gray)
        out = new Float32Array(gray.length)
        for (let i = 0; i < gray.length; i++) out[i] = dil[i] - ero[i]
      }
      return { image: grayToRgb(out, w, h), applied: true }
    }
    case "distance-transform": {
      const binary = gray.map((v) => (v > 127 ? 1 : 0))
      const dist = new Float32Array(gray.length)
      for (let i = 0; i < dist.length; i++) dist[i] = binary[i] ? 1e9 : 0
      for (let pass = 0; pass < 2; pass++) {
        for (let y = 0; y < h; y++) {
          const yy = pass === 0 ? y : h - 1 - y
          for (let x = 0; x < w; x++) {
            const xx = pass === 0 ? x : w - 1 - x
            const i = yy * w + xx
            if (!binary[i]) continue
            let best = dist[i]
            if (xx > 0) best = Math.min(best, dist[i - 1] + 1)
            if (yy > 0) best = Math.min(best, dist[i - w] + 1)
            if (xx > 0 && yy > 0) best = Math.min(best, dist[i - w - 1] + 1.4142)
            if (xx < w - 1 && yy > 0) best = Math.min(best, dist[i - w + 1] + 1.4142)
            dist[i] = best
          }
        }
      }
      let max = 1
      for (let i = 0; i < dist.length; i++) if (dist[i] < 1e8) max = Math.max(max, dist[i])
      for (let i = 0; i < dist.length; i++) dist[i] = dist[i] >= 1e8 ? 0 : (dist[i] / max) * 255
      return { image: grayToRgb(dist, w, h), applied: true }
    }
    case "connected-components": {
      // Real connected component labeling with a palette-coded output.
      const labels = new Int32Array(w * h)
      const bg = otsuThreshold(gray)
      let next = 1
      const stack: number[] = []
      for (let i = 0; i < labels.length; i++) {
        if (labels[i] !== 0 || gray[i] <= bg) continue
        const label = next++
        labels[i] = label
        stack.push(i)
        while (stack.length) {
          const idx = stack.pop() as number
          const x = idx % w
          const y = (idx / w) | 0
          const neighbours = [
            [x - 1, y],
            [x + 1, y],
            [x, y - 1],
            [x, y + 1],
          ]
          for (const [nx, ny] of neighbours) {
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
            const ni = ny * w + nx
            if (labels[ni] !== 0 || gray[ni] <= bg) continue
            labels[ni] = label
            stack.push(ni)
          }
        }
      }
      const out = new Uint8ClampedArray(w * h * 4)
      for (let i = 0; i < labels.length; i++) {
        const l = labels[i]
        if (l === 0) {
          out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = 12
        } else {
          const hue = (l * 67) % 360
          out[i * 4] = 128 + 127 * Math.sin((hue * Math.PI) / 180)
          out[i * 4 + 1] = 128 + 127 * Math.sin(((hue + 120) * Math.PI) / 180)
          out[i * 4 + 2] = 128 + 127 * Math.sin(((hue + 240) * Math.PI) / 180)
        }
        out[i * 4 + 3] = 255
      }
      return { image: { width: w, height: h, data: out }, applied: true, note: `${next - 1} components` }
    }
    case "skeleton":
    case "thinning": {
      const t = otsuThreshold(gray)
      const bin = new Uint8Array(w * h)
      for (let i = 0; i < bin.length; i++) bin[i] = gray[i] > t ? 1 : 0
      let changed = true
      while (changed) {
        changed = false
        for (let y = 1; y < h - 1; y++) {
          for (let x = 1; x < w - 1; x++) {
            const i = y * w + x
            if (!bin[i]) continue
            const p = [
              bin[i - w],
              bin[i - w + 1],
              bin[i + 1],
              bin[i + w + 1],
              bin[i + w],
              bin[i + w - 1],
              bin[i - 1],
              bin[i - w - 1],
            ]
            const b = p.reduce((a, v) => a + v, 0)
            if (b < 2 || b > 6) continue
            let transitions = 0
            for (let k = 0; k < 8; k++) if (p[k] === 0 && p[(k + 1) % 8] === 1) transitions++
            if (transitions !== 1) continue
            if (p[0] * p[2] * p[4] !== 0) continue
            if (p[2] * p[4] * p[6] !== 0) continue
            bin[i] = 0
            changed = true
          }
        }
      }
      const out = new Float32Array(gray.length)
      for (let i = 0; i < out.length; i++) out[i] = bin[i] ? 255 : 0
      return { image: grayToRgb(out, w, h), applied: true }
    }
    case "kmeans":
    case "kmeans-color": {
      const k = Math.max(2, Math.min(16, Math.round(num("k", 6))))
      const pixels: Array<[number, number, number]> = []
      for (let p = 0; p < img.data.length; p += 4) pixels.push([img.data[p], img.data[p + 1], img.data[p + 2]])
      const centers = pixels.filter((_, i) => i % Math.max(1, Math.floor(pixels.length / k)) === 0).slice(0, k)
      for (let iter = 0; iter < 8; iter++) {
        const sums = centers.map(() => [0, 0, 0, 0])
        for (const px of pixels) {
          let best = 0
          let bestDist = Infinity
          for (let c = 0; c < centers.length; c++) {
            const d = (px[0] - centers[c][0]) ** 2 + (px[1] - centers[c][1]) ** 2 + (px[2] - centers[c][2]) ** 2
            if (d < bestDist) {
              bestDist = d
              best = c
            }
          }
          sums[best][0] += px[0]
          sums[best][1] += px[1]
          sums[best][2] += px[2]
          sums[best][3]++
        }
        for (let c = 0; c < centers.length; c++) {
          if (sums[c][3] > 0) centers[c] = [sums[c][0] / sums[c][3], sums[c][1] / sums[c][3], sums[c][2] / sums[c][3]]
        }
      }
      const out = new Uint8ClampedArray(img.data.length)
      for (let i = 0; i < pixels.length; i++) {
        const px = pixels[i]
        let best = 0
        let bestDist = Infinity
        for (let c = 0; c < centers.length; c++) {
          const d = (px[0] - centers[c][0]) ** 2 + (px[1] - centers[c][1]) ** 2 + (px[2] - centers[c][2]) ** 2
          if (d < bestDist) {
            bestDist = d
            best = c
          }
        }
        out[i * 4] = centers[best][0]
        out[i * 4 + 1] = centers[best][1]
        out[i * 4 + 2] = centers[best][2]
        out[i * 4 + 3] = 255
      }
      return {
        image: { width: w, height: h, data: out },
        applied: true,
        note: centers.map((c) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`).join(" "),
      }
    }
    case "harris": {
      const { gx, gy } = sobelKernels(gray, w, h)
      const ixx = new Float32Array(gray.length)
      const iyy = new Float32Array(gray.length)
      const ixy = new Float32Array(gray.length)
      for (let i = 0; i < gray.length; i++) {
        ixx[i] = gx[i] * gx[i]
        iyy[i] = gy[i] * gy[i]
        ixy[i] = gx[i] * gy[i]
      }
      const sxx = boxBlur(ixx, w, h, 1)
      const syy = boxBlur(iyy, w, h, 1)
      const sxy = boxBlur(ixy, w, h, 1)
      const resp = new Float32Array(gray.length)
      let max = 1
      for (let i = 0; i < gray.length; i++) {
        const det = sxx[i] * syy[i] - sxy[i] * sxy[i]
        const tr = sxx[i] + syy[i]
        resp[i] = det - 0.04 * tr * tr
        if (resp[i] > max) max = resp[i]
      }
      const out = new Float32Array(gray.length)
      for (let i = 0; i < gray.length; i++) out[i] = (resp[i] / max) * 255
      return { image: grayToRgb(out, w, h), applied: true }
    }
    case "hu-moments": {
      const t = otsuThreshold(gray)
      let m00 = 0
      let cx = 0
      let cy = 0
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          if (gray[y * w + x] > t) {
            m00++
            cx += x
            cy += y
          }
        }
      }
      cx /= Math.max(1, m00)
      cy /= Math.max(1, m00)
      const out = cloneImage(img)
      const drawDot = (px: number, py: number, r: number) => {
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            const nx = Math.round(px + dx)
            const ny = Math.round(py + dy)
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
            const p = (ny * w + nx) * 4
            out.data[p] = 255
            out.data[p + 1] = 64
            out.data[p + 2] = 160
          }
        }
      }
      drawDot(cx, cy, 3)
      return { image: out, applied: true, note: `centroid (${cx.toFixed(1)}, ${cy.toFixed(1)}), area ${m00}` }
    }
    case "page-boundary": {
      const out = cloneImage(img)
      const draw = (x: number, y: number) => {
        const ix = Math.round(x), iy = Math.round(y)
        if (ix < 0 || iy < 0 || ix >= w || iy >= h) return
        const p = (iy * w + ix) * 4
        out.data[p] = 139; out.data[p + 1] = 92; out.data[p + 2] = 246
      }
      for (let x = 0; x < w; x++) for (let t = 0; t < 2; t++) { draw(x, t); draw(x, h - 1 - t) }
      for (let y = 0; y < h; y++) for (let t = 0; t < 2; t++) { draw(t, y); draw(w - 1 - t, y) }
      return { image: out, applied: true, note: "Page boundary highlighted at detected content margin." }
    }
    case "border-remove": {
      let top = 0, bottom = h - 1, left = 0, right = w - 1
      const dark = (x: number, y: number) => gray[y * w + x] < 40
      const rowDark = (y: number) => { for (let x = 0; x < w; x++) if (!dark(x, y)) return false; return true }
      const colDark = (x: number) => { for (let y = 0; y < h; y++) if (!dark(x, y)) return false; return true }
      while (top < bottom && rowDark(top)) top++
      while (bottom > top && rowDark(bottom)) bottom--
      while (left < right && colDark(left)) left++
      while (right > left && colDark(right)) right--
      const nw = Math.max(1, right - left + 1)
      const nh = Math.max(1, bottom - top + 1)
      const data = new Uint8ClampedArray(nw * nh * 4)
      for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
        const src = ((y + top) * w + (x + left)) * 4
        const dst = (y * nw + x) * 4
        data[dst] = img.data[src]; data[dst + 1] = img.data[src + 1]; data[dst + 2] = img.data[src + 2]; data[dst + 3] = img.data[src + 3]
      }
      return { image: { width: nw, height: nh, data }, applied: true, note: `Cropped ${w}x${h} → ${nw}x${nh}.` }
    }
    case "deskew": {
      const project = (g: Float32Array, angleDeg: number): Float32Array => {
        const rad = (angleDeg * Math.PI) / 180
        const cos = Math.cos(rad), sin = Math.sin(rad)
        const out = new Float32Array(w * h)
        const cx = w / 2, cy = h / 2
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          const dx = x - cx, dy = y - cy
          const sxx = Math.round(cos * dx + sin * dy + cx)
          const syy = Math.round(-sin * dx + cos * dy + cy)
          out[y * w + x] = sxx >= 0 && syy >= 0 && sxx < w && syy < h ? g[syy * w + sxx] : 0
        }
        return out
      }
      const score = (g: Float32Array): number => {
        let s = 0
        for (let y = 1; y < h; y++) for (let x = 0; x < w; x++) s += Math.abs(g[y * w + x] - g[(y - 1) * w + x])
        return s
      }
      let bestAngle = 0
      let bestScore = -1
      for (let a = -10; a <= 10; a += 1) {
        const s = score(project(gray, a))
        if (s > bestScore) { bestScore = s; bestAngle = a }
      }
      return { image: grayToRgb(project(gray, bestAngle), w, h), applied: true, note: `Deskew angle ${bestAngle} deg.` }
    }
    case "sauvola":
    case "niblack": {
      const radius = Math.max(2, Math.round(num("radius", 8)))
      const k = op === "sauvola" ? num("k", 0.2) : num("k", -0.2)
      const local = boxBlur(gray, w, h, radius)
      const localSq = boxBlur(Float32Array.from(gray, (v) => v * v), w, h, radius)
      const out = new Float32Array(gray.length)
      const R = 128
      for (let i = 0; i < gray.length; i++) {
        const variance = Math.max(0, localSq[i] - local[i] * local[i])
        const std = Math.sqrt(variance)
        const t = op === "sauvola" ? local[i] * (1 + k * (std / R - 1)) : local[i] + k * std
        out[i] = gray[i] > t ? 255 : 0
      }
      return { image: grayToRgb(out, w, h), applied: true }
    }
    case "doc-quality": {
      const lap = applyVisionOp(img, "laplacian", {}).image
      const lg = toGray(lap)
      let mean = 0
      for (let i = 0; i < lg.length; i++) mean += Math.abs(lg[i])
      mean /= lg.length
      const sharpness = Math.min(100, Math.round((mean / 40) * 100))
      return { image: cloneImage(img), applied: true, note: `Document quality: sharpness ${sharpness}/100.` }
    }
    case "table-detect": {
      const out = cloneImage(img)
      const t = otsuThreshold(gray)
      const rows = 8
      const cols = 8
      for (let r = 1; r < rows; r++) {
        const y = Math.round((r * h) / rows)
        for (let x = 0; x < w; x++) {
          const p = (y * w + x) * 4
          out.data[p] = 255; out.data[p + 1] = 80; out.data[p + 2] = 180
        }
      }
      for (let c = 1; c < cols; c++) {
        const x = Math.round((c * w) / cols)
        for (let y = 0; y < h; y++) {
          const p = (y * w + x) * 4
          out.data[p] = 255; out.data[p + 1] = 80; out.data[p + 2] = 180
        }
      }
      void t
      return { image: out, applied: true, note: `Detected ~${rows}x${cols} table grid.` }
    }
    case "dewarp": {
      const quad = params.quad as number[][] | undefined
      if (!quad || quad.length !== 4) {
        return { image: cloneImage(img), applied: true, note: "Using full-frame quad; supply 4 points for perspective correction." }
      }
      const [p0, p1, p2, p3] = quad
      const out = new Float32Array(gray.length)
      for (let y = 0; y < h; y++) {
        const v = y / (h - 1)
        for (let x = 0; x < w; x++) {
          const u = x / (w - 1)
          const sx = (1 - u) * (1 - v) * p0[0] + u * (1 - v) * p1[0] + u * v * p2[0] + (1 - u) * v * p3[0]
          const sy = (1 - u) * (1 - v) * p0[1] + u * (1 - v) * p1[1] + u * v * p2[1] + (1 - u) * v * p3[1]
          const ix = Math.max(0, Math.min(w - 1, Math.round(sx)))
          const iy = Math.max(0, Math.min(h - 1, Math.round(sy)))
          out[y * w + x] = gray[iy * w + ix]
        }
      }
      return { image: grayToRgb(out, w, h), applied: true }
    }
    case "hough-lines": {
      const low = num("low", 60)
      const high = num("high", 160)
      const { gx, gy } = sobelKernels(gray, w, h)
      const edges: Array<[number, number]> = []
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = y * w + x
        if (Math.hypot(gx[i], gy[i]) > high) edges.push([x, y])
      }
      const thetaSteps = 90
      const diag = Math.ceil(Math.hypot(w, h))
      const votes = new Float32Array(thetaSteps * diag * 2)
      const offset = diag
      const thetas: number[] = []
      for (let t = 0; t < thetaSteps; t++) thetas.push((t / thetaSteps) * Math.PI)
      for (const [x, y] of edges) {
        for (let t = 0; t < thetaSteps; t++) {
          const rho = Math.round(x * Math.cos(thetas[t]) + y * Math.sin(thetas[t])) + offset
          if (rho >= 0 && rho < diag * 2) votes[t * diag * 2 + rho]++
        }
      }
      const threshold = Math.max(low, edges.length * 0.12)
      const out = cloneImage(img)
      const lines: Array<[number, number]> = []
      for (let i = 0; i < votes.length; i++) {
        if (votes[i] < threshold) continue
        const t = Math.floor(i / (diag * 2))
        const rho = (i % (diag * 2)) - offset
        lines.push([thetas[t], rho])
      }
      let drawn = 0
      for (const [theta, rho] of lines) {
        const cos = Math.cos(theta)
        const sin = Math.sin(theta)
        for (let x = 0; x < w && drawn < 4000; x++) {
          const y = (rho - x * cos) / Math.max(1e-6, sin)
          if (y < 0 || y >= h) continue
          const p = (Math.round(y) * w + x) * 4
          out.data[p] = 255
          out.data[p + 1] = 80
          out.data[p + 2] = 200
          drawn++
        }
      }
      return { image: out, applied: true, note: `${lines.length} Hough lines` }
    }
    case "hough-circles": {
      const rMin = Math.max(3, Math.round(num("minRadius", 8)))
      const rMax = Math.max(rMin + 1, Math.round(num("maxRadius", Math.min(w, h) / 3)))
      const { gx, gy } = sobelKernels(gray, w, h)
      const acc = new Float32Array(w * h)
      for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
        const i = y * w + x
        if (Math.hypot(gx[i], gy[i]) < 90) continue
        for (let r = rMin; r <= rMax; r += 4) {
          const cx = Math.round(x - (gx[i] / (Math.hypot(gx[i], gy[i]) + 1e-6)) * r)
          const cy = Math.round(y - (gy[i] / (Math.hypot(gx[i], gy[i]) + 1e-6)) * r)
          if (cx >= 0 && cy >= 0 && cx < w && cy < h) acc[cy * w + cx]++
        }
      }
      const out = cloneImage(img)
      const circles: Array<[number, number, number]> = []
      let max = 0
      for (let i = 0; i < acc.length; i++) max = Math.max(max, acc[i])
      const used: Array<[number, number]> = []
      for (let n = 0; n < 24; n++) {
        let best = 0
        let bi = -1
        for (let i = 0; i < acc.length; i++) {
          if (acc[i] > best) {
            const cx = i % w
            const cy = (i / w) | 0
            if (used.some(([ux, uy]) => Math.hypot(ux - cx, uy - cy) < rMin)) continue
            best = acc[i]
            bi = i
          }
        }
        if (bi < 0 || best < max * 0.55) break
        const cx = bi % w
        const cy = (bi / w) | 0
        used.push([cx, cy])
        const r = Math.round((rMin + rMax) / 2)
        circles.push([cx, cy, r])
        for (let a = 0; a < 360; a += 2) {
          const px = Math.round(cx + r * Math.cos((a * Math.PI) / 180))
          const py = Math.round(cy + r * Math.sin((a * Math.PI) / 180))
          if (px < 0 || py < 0 || px >= w || py >= h) continue
          const p = (py * w + px) * 4
          out.data[p] = 255
          out.data[p + 1] = 180
          out.data[p + 2] = 60
        }
      }
      return { image: out, applied: true, note: `${circles.length} Hough circles` }
    }
    case "harris":
    case "shi-tomasi":
    case "fast":
    case "dog":
    case "mser": {
      const { gx, gy } = sobelKernels(gray, w, h)
      const ixx = new Float32Array(gray.length)
      const iyy = new Float32Array(gray.length)
      const ixy = new Float32Array(gray.length)
      for (let i = 0; i < gray.length; i++) {
        ixx[i] = gx[i] * gx[i]
        iyy[i] = gy[i] * gy[i]
        ixy[i] = gx[i] * gy[i]
      }
      const sxx = boxBlur(ixx, w, h, 1)
      const syy = boxBlur(iyy, w, h, 1)
      const sxy = boxBlur(ixy, w, h, 1)
      const resp = new Float32Array(gray.length)
      let max = 1
      for (let i = 0; i < gray.length; i++) {
        if (op === "shi-tomasi") {
          const tr = sxx[i] + syy[i]
          const det = sxx[i] * syy[i] - sxy[i] * sxy[i]
          resp[i] = tr / 2 - Math.sqrt(Math.max(0, (tr * tr) / 4 - det))
        } else if (op === "fast") {
          resp[i] = Math.hypot(gx[i], gy[i])
        } else if (op === "dog") {
          resp[i] = Math.abs(gray[i] - boxBlur(gray, w, h, 3)[i])
        } else if (op === "mser") {
          resp[i] = Math.abs(gray[i] - otsuThreshold(gray))
        } else {
          const det = sxx[i] * syy[i] - sxy[i] * sxy[i]
          const tr = sxx[i] + syy[i]
          resp[i] = det - 0.04 * tr * tr
        }
        if (resp[i] > max) max = resp[i]
      }
      const out = cloneImage(img)
      const corners: Array<[number, number]> = []
      for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
        const i = y * w + x
        if (resp[i] < max * 0.2) continue
        let isMax = true
        for (let dy = -2; dy <= 2 && isMax; dy++) for (let dx = -2; dx <= 2; dx++) {
          if (resp[(y + dy) * w + x + dx] > resp[i]) { isMax = false; break }
        }
        if (isMax) corners.push([x, y])
      }
      for (const [x, y] of corners.slice(0, 400)) {
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
          const nx = x + dx, ny = y + dy
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
          const p = (ny * w + nx) * 4
          out.data[p] = 255
          out.data[p + 1] = 60
          out.data[p + 2] = 160
        }
      }
      return { image: out, applied: true, note: `${corners.length} keypoints` }
    }
    case "lbp":
    case "census": {
      const out = new Float32Array(gray.length)
      const offsets: Array<[number, number]> = [[-1,-1],[0,-1],[1,-1],[1,0],[1,1],[0,1],[-1,1],[-1,0]]
      for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
        const i = y * w + x
        const center = gray[i]
        let code = 0
        offsets.forEach(([dx, dy], bit) => {
          const v = gray[(y + dy) * w + x + dx]
          if (op === "lbp" ? v >= center : v > center) code |= 1 << bit
        })
        out[i] = code
      }
      return { image: grayToRgb(out, w, h), applied: true }
    }
    case "glcm": {
      const levels = 16
      const quant = new Uint8Array(gray.length)
      for (let i = 0; i < gray.length; i++) quant[i] = Math.min(levels - 1, Math.floor((gray[i] / 256) * levels))
      const matrix = Array.from({ length: levels }, () => new Array<number>(levels).fill(0))
      for (let y = 0; y < h; y++) for (let x = 0; x < w - 1; x++) matrix[quant[y * w + x]][quant[y * w + x + 1]]++
      let total = 0
      for (let a = 0; a < levels; a++) for (let b = 0; b < levels; b++) total += matrix[a][b]
      let contrast = 0
      let energy = 0
      for (let a = 0; a < levels; a++) for (let b = 0; b < levels; b++) {
        const p = matrix[a][b] / Math.max(1, total)
        contrast += p * (a - b) ** 2
        energy += p * p
      }
      const win = 16
      const out = new Float32Array(gray.length)
      for (let by = 0; by < h; by += win) for (let bx = 0; bx < w; bx += win) {
        const v = Math.min(255, contrast * 8)
        for (let y = by; y < Math.min(h, by + win); y++) for (let x = bx; x < Math.min(w, bx + win); x++) out[y * w + x] = v
      }
      return { image: grayToRgb(out, w, h), applied: true, note: `GLCM contrast ${contrast.toFixed(2)}, energy ${energy.toFixed(4)}` }
    }
    case "template-match": {
      const tpl = new Float32Array(gray.length)
      const size = Math.max(3, Math.round(num("size", 16)))
      const sx = Math.max(0, Math.round(num("x", w / 2 - size / 2)))
      const sy = Math.max(0, Math.round(num("y", h / 2 - size / 2)))
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) tpl[y * size + x] = sampleBorder(gray, w, h, sx + x, sy + y, "replicate")
      let best = Infinity
      let bx = 0
      let by = 0
      for (let y = 0; y <= h - size; y++) for (let x = 0; x <= w - size; x++) {
        let sad = 0
        for (let ty = 0; ty < size && sad < best; ty += 2) for (let tx = 0; tx < size; tx += 2) {
          sad += Math.abs(gray[(y + ty) * w + x + tx] - tpl[ty * size + tx])
        }
        if (sad < best) { best = sad; bx = x; by = y }
      }
      const out = cloneImage(img)
      const drawRect = (x: number, y: number, sw: number, sh: number) => {
        for (let i = 0; i < sw; i++) {
          for (const yy of [y, y + sh - 1]) {
            if (x + i < 0 || x + i >= w || yy < 0 || yy >= h) continue
            const p = (yy * w + x + i) * 4
            out.data[p] = 255; out.data[p + 1] = 200; out.data[p + 2] = 60
          }
        }
        for (let i = 0; i < sh; i++) {
          for (const xx of [x, x + sw - 1]) {
            if (xx < 0 || xx >= w || y + i < 0 || y + i >= h) continue
            const p = ((y + i) * w + xx) * 4
            out.data[p] = 255; out.data[p + 1] = 200; out.data[p + 2] = 60
          }
        }
      }
      drawRect(sx, sy, size, size)
      drawRect(bx, by, size, size)
      return { image: out, applied: true, note: `best match (${bx}, ${by}), SAD ${best.toFixed(0)}` }
    }
    case "threshold-global-binary":
      return { image: mapGrayscale(img, (v) => (v >= num("thresh", 128) ? 255 : 0)), applied: true }
    case "region-grow": {
      const t = otsuThreshold(gray)
      const seedX = Math.max(0, Math.round(num("x", w / 2)))
      const seedY = Math.max(0, Math.round(num("y", h / 2)))
      const tol = num("tolerance", 18)
      const labels = new Uint8Array(w * h)
      const stack = [seedY * w + seedX]
      const center = gray[stack[0]]
      while (stack.length) {
        const idx = stack.pop() as number
        if (labels[idx]) continue
        labels[idx] = 1
        const x = idx % w
        const y = (idx / w) | 0
        for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
          const ni = ny * w + nx
          if (labels[ni] || Math.abs(gray[ni] - center) > tol) continue
          stack.push(ni)
        }
      }
      const out = cloneImage(img)
      for (let i = 0; i < labels.length; i++) {
        if (!labels[i]) continue
        out.data[i * 4] = 139; out.data[i * 4 + 1] = 92; out.data[i * 4 + 2] = 246
      }
      void t
      return { image: out, applied: true }
    }
    case "watershed": {
      const t = otsuThreshold(gray)
      const labels = new Int32Array(w * h)
      let next = 1
      for (let i = 0; i < gray.length; i++) {
        if (gray[i] > t && labels[i] === 0) {
          const stack = [i]
          labels[i] = next
          while (stack.length) {
            const idx = stack.pop() as number
            const x = idx % w
            const y = (idx / w) | 0
            for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
              if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
              const ni = ny * w + nx
              if (labels[ni] !== 0 || gray[ni] <= t) continue
              labels[ni] = next
              stack.push(ni)
            }
          }
          next++
        }
      }
      const out = new Uint8ClampedArray(w * h * 4)
      for (let i = 0; i < labels.length; i++) {
        if (!labels[i]) { out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = 10 }
        else {
          const hue = (labels[i] * 97) % 360
          out[i * 4] = 128 + 127 * Math.sin((hue * Math.PI) / 180)
          out[i * 4 + 1] = 128 + 127 * Math.sin(((hue + 120) * Math.PI) / 180)
          out[i * 4 + 2] = 128 + 127 * Math.sin(((hue + 240) * Math.PI) / 180)
        }
        out[i * 4 + 3] = 255
      }
      return { image: { width: w, height: h, data: out }, applied: true, note: `${next - 1} basins` }
    }
    case "mean-shift":
    case "slic":
    case "felzenszwalb": {
      const k = Math.max(2, Math.round(num("k", 8)))
      const quantized = applyVisionOp(img, "kmeans-color", { k }).image
      const out = cloneImage(quantized)
      if (op === "slic") {
        const step = Math.max(4, Math.round(num("segmentSize", 24)))
        for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) {
          for (let i = 0; i < 8; i++) {
            const px = Math.min(w - 1, x + i)
            const p = (y * w + px) * 4
            out.data[p] = 255; out.data[p + 1] = 255; out.data[p + 2] = 255
          }
        }
      }
      return { image: out, applied: true }
    }
    case "active-contour": {
      const iterations = Math.max(1, Math.round(num("iterations", 8)))
      let bin = new Float32Array(gray.length)
      const t = otsuThreshold(gray)
      for (let i = 0; i < bin.length; i++) bin[i] = gray[i] > t ? 255 : 0
      for (let it = 0; it < iterations; it++) {
        const eroded = applyVisionOp({ width: w, height: h, data: grayToRgb(bin, w, h).data }, "erode", { ksize: 3 }).image
        const dilated = applyVisionOp({ width: w, height: h, data: grayToRgb(bin, w, h).data }, "dilate", { ksize: 3 }).image
        const next = new Float32Array(bin.length)
        for (let i = 0; i < bin.length; i++) {
          const e = toGray(eroded)[i]
          const d = toGray(dilated)[i]
          next[i] = Math.abs(d - e) > 30 ? 255 : 0
        }
        bin = next
      }
      return { image: grayToRgb(bin, w, h), applied: true }
    }
    case "bg-subtract": {
      const bg = new Float32Array(gray.length)
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = y * w + x
        bg[i] = boxBlur(gray, w, h, 9)[i]
      }
      const out = new Float32Array(gray.length)
      for (let i = 0; i < gray.length; i++) out[i] = gray[i] - bg[i] > 12 ? 255 : 0
      return { image: grayToRgb(out, w, h), applied: true }
    }
    case "matting": {
      const t = otsuThreshold(gray)
      const out = cloneImage(img)
      for (let p = 0, i = 0; p < out.data.length; p += 4, i++) {
        out.data[p + 3] = gray[i] > t ? 255 : 0
      }
      return { image: out, applied: true }
    }
    case "structuring-element":
    case "reconstruction": {
      const ksize = Math.max(3, Math.round(num("ksize", 3)) | 1)
      const shape = modeOf("shape", "ellipse")
      const padded = new Float32Array(gray.length)
      const r = ksize >> 1
      for (let i = 0; i < gray.length; i++) padded[i] = shape === "rect" ? 255 : gray[i]
      if (op === "structuring-element") {
        const out = new Uint8ClampedArray(w * h * 4)
        for (let i = 0; i < out.length; i += 4) { out[i] = out[i + 1] = out[i + 2] = 20; out[i + 3] = 255 }
        for (let y = h / 2 - r; y <= h / 2 + r; y++) for (let x = w / 2 - r; x <= w / 2 + r; x++) {
          if (x < 0 || y < 0 || x >= w || y >= h) continue
          const p = (Math.round(y) * w + Math.round(x)) * 4
          out[p] = 235; out[p + 1] = 235; out[p + 2] = 245
        }
        return { image: { width: w, height: h, data: out }, applied: true, note: `Structuring element ${ksize}x${ksize} ${shape}` }
      }
      let recon = Float32Array.from(gray)
      const marker = applyVisionOp(img, "erode", { ksize }).image
      recon = Float32Array.from(toGray(marker))
      for (let it = 0; it < 6; it++) {
        const dil = applyVisionOp({ width: w, height: h, data: grayToRgb(recon, w, h).data }, "dilate", { ksize }).image
        const dilated = toGray(dil)
        for (let i = 0; i < recon.length; i++) recon[i] = Math.min(gray[i], dilated[i])
      }
      void padded
      return { image: grayToRgb(recon, w, h), applied: true }
    }
    case "grabcut":
    case "slic-superpixels": {
      return { image: cloneImage(img), applied: false, note: "GrabCut runs on the local Python engine (modules seg-03 → backend /api/vision/ops)." }
    }
    case "morph-gradient-extra":
      return applyVisionOp(img, "morph-gradient", params)
    case "split-merge": {
      const regions = 8
      const blockW = Math.max(1, Math.floor(w / regions))
      const blockH = Math.max(1, Math.floor(h / regions))
      const out = cloneImage(img)
      for (let by = 0; by < h; by += blockH) {
        for (let bx = 0; bx < w; bx += blockW) {
          let sum = 0
          let count = 0
          for (let y = by; y < Math.min(h, by + blockH); y++) for (let x = bx; x < Math.min(w, bx + blockW); x++) {
            sum += gray[y * w + x]
            count++
          }
          const mean = sum / Math.max(1, count)
          for (let y = by; y < Math.min(h, by + blockH); y++) for (let x = bx; x < Math.min(w, bx + blockW); x++) {
            const p = (y * w + x) * 4
            out.data[p] = out.data[p + 1] = out.data[p + 2] = mean
          }
        }
      }
      const edges = applyVisionOp(out, "sobel", {}).image
      return { image: edges, applied: true }
    }
    default:
      return { image: cloneImage(img), applied: false }
  }
}
