export type CodeTarget = "opencv" | "skimage" | "ffmpeg" | "imagemagick"

export interface CodeBlock {
  target: CodeTarget
  label: string
  language: string
  source: string
}

export interface CodeExportInput {
  segment: string
  ops: Array<{ op: string; params: Record<string, unknown> }>
}

const safe = (value: unknown) => JSON.stringify(value)

export function buildCodeBlocks(input: CodeExportInput): CodeBlock[] {
  const cvLines = [
    "import cv2",
    "import numpy as np",
    "",
    "img = cv2.imread('input.png')",
    "if img is None:",
    "    raise SystemExit('input.png not found')",
  ]
  const skLines = [
    "import numpy as np",
    "from PIL import Image",
    "import skimage as sk",
    "",
    "img = np.array(Image.open('input.png').convert('RGB'))",
  ]
  const ff: string[] = ["ffmpeg -y -i input.png -vf \"format=gray"]
  const im: string[] = ["magick input.png"]

  for (const step of input.ops) {
    const p = step.params
    const { op } = step
    if (op === "grayscale") {
      cvLines.push("img = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)")
      skLines.push("img = sk.color.rgb2gray(img)")
      ff.push("hue=s=0")
    } else if (op === "canny") {
      cvLines.push(`img = cv2.Canny(img, ${Number(p.low ?? 80)}, ${Number(p.high ?? 180)})`)
      skLines.push(`img = sk.feature.canny(img, sigma=${Number(p.sigma ?? 1)})`)
      im.push("morphology Canny 5x1+1+0")
    } else if (op === "sobel") {
      cvLines.push(`img = cv2.convertScaleAbs(cv2.Sobel(img, cv2.CV_64F, ${Number(p.dx ?? 1)}, ${Number(p.dy ?? 0)}, ksize=${Number(p.ksize ?? 3)}))`)
      skLines.push(`img = sk.filters.sobel(img)`)
    } else if (op === "threshold_otsu") {
      cvLines.push("_, img = cv2.threshold(img, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)")
      skLines.push("img = sk.filters.threshold_otsu(img) < img")
    } else if (op === "gaussian_blur" || op === "gaussian") {
      cvLines.push(`img = cv2.GaussianBlur(img, (0, 0), sigmaX=${Number(p.sigma ?? 1.5)})`)
      skLines.push(`img = sk.filters.gaussian(img, sigma=${Number(p.sigma ?? 1.5)})`)
      ff.push(`gblur=sigma=${Number(p.sigma ?? 1.5)}`)
    } else if (op === "median_blur" || op === "median") {
      cvLines.push(`img = cv2.medianBlur(img, ${Number(p.ksize ?? 5)})`)
      skLines.push(`img = sk.filters.median(img, footprint=sk.morphology.disk(${Math.round(Number(p.ksize ?? 5) / 2)}))`)
      im.push(`-statistic Median ${Number(p.ksize ?? 5)}x${Number(p.ksize ?? 5)}`)
    } else if (op === "bilateral") {
      cvLines.push(`img = cv2.bilateralFilter(img, ${Number(p.d ?? 9)}, ${Number(p.sigma_color ?? 75)}, ${Number(p.sigma_space ?? 75)})`)
      skLines.push(`img = sk.restoration.denoise_bilateral(img, sigma_color=${Number(p.sigma_color ?? 0.1)}, sigma_spatial=${Number(p.sigma_space ?? 2)})`)
    } else if (op === "unsharp") {
      cvLines.push(`blurred = cv2.GaussianBlur(img, (0, 0), ${Number(p.sigma ?? 1.5)})`)
      cvLines.push(`img = cv2.addWeighted(img, 1.0 + ${Number(p.amount ?? 1.2)}, blurred, -${Number(p.amount ?? 1.2)}, 0)`)
      skLines.push(`img = sk.filters.unsharp_mask(img, radius=${Number(p.sigma ?? 1.5)}, amount=${Number(p.amount ?? 1.2)})`)
    } else if (op === "gamma") {
      cvLines.push(`gamma = ${Number(p.gamma ?? 1.0)}`)
      cvLines.push("lut = np.array([((i / 255.0) ** gamma) * 255 for i in range(256)], dtype=np.uint8)")
      cvLines.push("img = cv2.LUT(img, lut)")
      skLines.push(`img = sk.exposure.adjust_gamma(img, ${Number(p.gamma ?? 1.0)})`)
    } else if (op === "invert" || op === "negative") {
      cvLines.push("img = cv2.bitwise_not(img)")
      skLines.push("img = sk.util.invert(img)")
      ff.push("negate")
    } else if (op === "morph_erode" || op === "erode") {
      const k = Number(p.ksize ?? 3) | 1
      cvLines.push(`kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (${k}, ${k}))`)
      cvLines.push("img = cv2.erode(img, kernel)")
      im.push(`-morphology Erode Disk:${(k / 2).toFixed(1)}`)
    } else if (op === "morph_dilate" || op === "dilate") {
      const k = Number(p.ksize ?? 3) | 1
      cvLines.push(`kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (${k}, ${k}))`)
      cvLines.push("img = cv2.dilate(img, kernel)")
      im.push(`-morphology Dilate Disk:${(k / 2).toFixed(1)}`)
    } else if (op === "histogram_equalization") {
      cvLines.push("img = cv2.equalizeHist(cv2.cvtColor(img, cv2.COLOR_BGR2GRAY) if img.ndim == 3 else img)")
      skLines.push("img = sk.exposure.equalize_hist(img)")
      ff.push("histeq")
    } else if (op === "enhance_contrast") {
      cvLines.push(`clahe = cv2.createCLAHE(clipLimit=${Number(p.clip ?? 2.0)}, tileGridSize=(8, 8))`)
      cvLines.push("img = clahe.apply(cv2.cvtColor(img, cv2.COLOR_BGR2GRAY))")
      skLines.push(`img = sk.exposure.equalize_adapthist(img, clip_limit=${Number(p.clip ?? 0.01)})`)
    } else if (op === "sharpen_conv") {
      cvLines.push(`kernel = np.array(${safe(p.kernel ?? [[0, -1, 0], [-1, 5, -1], [0, -1, 0]])}, dtype=np.float32)`)
      cvLines.push("img = cv2.filter2D(img, -1, kernel)")
    } else if (op === "dft_filter") {
      cvLines.push("# FFT domain filter")
      cvLines.push(`radius = ${Number(p.radius ?? 40)}  # mode=${String(p.mode ?? "lowpass")}`)
    } else if (op === "resize_interp") {
      const map: Record<string, string> = { nearest: "INTER_NEAREST", bilinear: "INTER_LINEAR", bicubic: "INTER_CUBIC", lanczos: "INTER_LANCZOS4" }
      cvLines.push(`img = cv2.resize(img, None, fx=${Number(p.scale ?? 1)}, fy=${Number(p.scale ?? 1)}, interpolation=cv2.${map[String(p.interp ?? "bilinear")] ?? "INTER_LINEAR"})`)
    } else if (op === "barcode" || op === "qr") {
      cvLines.push("detector = cv2.QRCodeDetector()")
      cvLines.push("value, points, _ = detector.detectAndDecode(img)")
    }
  }

  cvLines.push("cv2.imwrite('output.png', img)")
  skLines.push("Image.fromarray(sk.img_as_ubyte(sk.util.img_as_float(img))).save('output.png')")
  ff.push(`\" -frames:v 1 output.png`)
  im.push("output.png")

  return [
    { target: "opencv", label: "Python OpenCV", language: "python", source: cvLines.join("\n") },
    { target: "skimage", label: "Python scikit-image", language: "python", source: skLines.join("\n") },
    { target: "ffmpeg", label: "FFmpeg", language: "bash", source: ff.join(",") + (ff.length > 1 ? "" : ",null") },
    { target: "imagemagick", label: "ImageMagick", language: "bash", source: im.join(" ") },
  ]
}
