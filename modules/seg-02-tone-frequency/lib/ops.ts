import type { OpSpec } from "@/modules/shared-core/components/vision-workbench"

const select = (key: string, label: string, values: string[], def: string) => [
  { key, label, kind: "select" as const, options: values.map((value) => ({ value, label: value })), default: def },
]

export const SEQUENCE: OpSpec[] = [
  { op: "bit-depth", label: "Bit-depth / dynamic range", params: [{ key: "levels", label: "Levels", kind: "number", min: 2, max: 32, step: 1, default: 8 }] },
  { op: "sampling", label: "Spatial sampling & quantization", params: [{ key: "factor", label: "Block size", kind: "number", min: 1, max: 16, step: 1, default: 4 }] },
  { op: "grayscale", label: "Grayscale conversion" },
  { op: "channels", label: "RGB channel inspector", params: select("channel", "Channel", ["r", "g", "b", "a"], "r") },
  { op: "hsv", label: "HSV color space" },
  { op: "lab", label: "CIELAB color space" },
  { op: "ycbcr", label: "YCbCr color space" },
  { op: "cmyk", label: "CMYK color space" },
  {
    op: "brightness-contrast",
    label: "Brightness & contrast",
    params: [
      { key: "brightness", label: "Brightness", kind: "number", min: -100, max: 100, step: 1, default: 0 },
      { key: "contrast", label: "Contrast", kind: "number", min: 0.2, max: 3, step: 0.05, default: 1 },
    ],
  },
  { op: "negative", label: "Negative image" },
  {
    op: "piecewise-stretch",
    label: "Piecewise contrast stretching",
    params: [
      { key: "inLow", label: "In low", kind: "number", min: 0, max: 255, step: 1, default: 40 },
      { key: "inHigh", label: "In high", kind: "number", min: 0, max: 255, step: 1, default: 210 },
      { key: "outLow", label: "Out low", kind: "number", min: 0, max: 255, step: 1, default: 0 },
      { key: "outHigh", label: "Out high", kind: "number", min: 0, max: 255, step: 1, default: 255 },
    ],
  },
  { op: "gamma", label: "Gamma transform", params: [{ key: "gamma", label: "Gamma", kind: "number", min: 0.1, max: 3, step: 0.05, default: 1 }] },
  { op: "log", label: "Log transform" },
  { op: "tone-map", label: "HDR tone mapping (Reinhard)", params: [{ key: "exposure", label: "Exposure", kind: "number", min: 0.1, max: 4, step: 0.05, default: 1.2 }] },
  { op: "white-balance", label: "White balance (gray world)" },
  { op: "shadow-removal", label: "Shadow removal", params: [{ key: "radius", label: "Radius", kind: "number", min: 2, max: 40, step: 1, default: 12 }] },
  { op: "blend", label: "Image arithmetic & blending", params: select("blend", "Blend", ["add", "subtract", "multiply", "screen", "difference", "xor"], "multiply") },
  { op: "hist-equalize", label: "Histogram equalization" },
  {
    op: "clahe",
    label: "CLAHE",
    params: [
      { key: "tiles", label: "Tiles", kind: "number", min: 2, max: 16, step: 1, default: 8 },
      { key: "clip", label: "Clip limit", kind: "number", min: 1, max: 6, step: 0.1, default: 2 },
    ],
  },
  { op: "hist-spec", label: "Histogram specification" },
  { op: "hist-backproject", label: "Histogram backprojection" },
  {
    op: "convolve",
    label: "Convolution vs correlation",
    params: [
      { key: "ksize", label: "Kernel size", kind: "number", min: 3, max: 7, step: 2, default: 3 },
    ],
  },
  { op: "custom-kernel", label: "Custom kernel matrix", params: [{ key: "ksize", label: "Kernel size", kind: "number", min: 3, max: 7, step: 2, default: 3 }] },
  { op: "convolve", label: "Boundary padding modes" },
  { op: "resample", label: "Resampling interpolation", params: [{ key: "scale", label: "Scale", kind: "number", min: 0.1, max: 2, step: 0.05, default: 0.5 }] },
  { op: "mean-filter", label: "Mean smoothing filter", params: [{ key: "radius", label: "Radius", kind: "number", min: 1, max: 8, step: 1, default: 1 }] },
  { op: "gaussian-filter", label: "Gaussian smoothing filter", params: [{ key: "sigma", label: "Sigma", kind: "number", min: 0.3, max: 6, step: 0.1, default: 1.5 }] },
  { op: "median-filter", label: "Median filter", params: [{ key: "ksize", label: "Kernel", kind: "number", min: 3, max: 9, step: 2, default: 3 }] },
  {
    op: "unsharp",
    label: "Unsharp masking",
    params: [
      { key: "sigma", label: "Sigma", kind: "number", min: 0.3, max: 6, step: 0.1, default: 1.5 },
      { key: "amount", label: "Amount", kind: "number", min: 0.1, max: 3, step: 0.1, default: 1.2 },
    ],
  },
  { op: "laplacian-sharpen", label: "Laplacian sharpening", params: [{ key: "amount", label: "Amount", kind: "number", min: 0.1, max: 3, step: 0.1, default: 1 }] },
  { op: "noise", label: "Noise generator", params: select("kind", "Noise", ["gaussian", "salt-pepper", "poisson", "speckle"], "gaussian") },
  { op: "bilateral", label: "Bilateral filter", params: [{ key: "sigma_space", label: "Sigma space", kind: "number", min: 0.5, max: 5, step: 0.5, default: 2 }] },
  { op: "guided", label: "Guided filter", params: [{ key: "radius", label: "Radius", kind: "number", min: 1, max: 8, step: 1, default: 2 }] },
  { op: "nlm", label: "Non-local means", params: [{ key: "h", label: "h", kind: "number", min: 1, max: 40, step: 1, default: 10 }] },
  { op: "bm3d", label: "BM3D approximation" },
  { op: "wiener", label: "Wiener deconvolution", params: [{ key: "sigma", label: "Sigma", kind: "number", min: 0.4, max: 4, step: 0.1, default: 1.4 }] },
  { op: "richardson-lucy", label: "Richardson-Lucy deconvolution" },
  { op: "inpaint", label: "Inpainting", params: [{ key: "threshold", label: "Mask threshold", kind: "number", min: 0, max: 120, step: 1, default: 40 }] },
  { op: "super-res", label: "Super-resolution (bicubic + sharpen)", params: [{ key: "factor", label: "Factor", kind: "number", min: 2, max: 4, step: 1, default: 2 }] },
  { op: "dehaze", label: "Dehazing (dark channel)", params: [{ key: "t0", label: "Min transmission", kind: "number", min: 0.05, max: 0.6, step: 0.05, default: 0.1 }] },
  { op: "retinex", label: "Multi-scale Retinex" },
  { op: "fft", label: "2D FFT magnitude spectrum" },
  {
    op: "fft-mask",
    label: "Frequency-domain mask",
    params: [
      ...select("mode", "Mode", ["lowpass", "highpass", "bandpass", "notch", "gaussian", "butterworth"], "lowpass"),
      { key: "radius", label: "Radius", kind: "number", min: 4, max: 200, step: 1, default: 40 },
    ],
  },
  { op: "wavelet", label: "Wavelet decomposition (Haar)", params: [{ key: "levels", label: "Levels", kind: "number", min: 1, max: 4, step: 1, default: 2 }] },
  { op: "gabor", label: "Gabor filter", params: [{ key: "theta", label: "Theta", kind: "number", min: 0, max: 3.1, step: 0.1, default: 0 }] },
  { op: "radon", label: "Radon transform (sinogram)" },
]
