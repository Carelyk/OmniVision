import type { OpSpec } from "@/modules/shared-core/components/vision-workbench"

const num = (key: string, label: string, min: number, max: number, step: number, def: number) => ({ key, label, kind: "number" as const, min, max, step, default: def })
const sel = (key: string, label: string, values: string[], def: string) => ({
  key,
  label,
  kind: "select" as const,
  options: values.map((value) => ({ value, label: value })),
  default: def,
})

export const DOMAIN_OPS: OpSpec[] = [
  // Video & motion
  { op: "frame-diff", label: "Frame differencing", server: true },
  { op: "block-match", label: "Block matching & motion compensation", server: true },
  { op: "flow-lk", label: "Lucas-Kanade optical flow", server: true },
  { op: "flow-hs", label: "Horn-Schunck optical flow", server: true },
  { op: "flow-farneback", label: "Farneback optical flow", server: true },
  { op: "flow-raft", label: "RAFT optical flow", server: true },
  { op: "track-kalman", label: "Kalman filter tracking", server: true },
  { op: "track-particle", label: "Particle filter tracking", server: true },
  { op: "track-sort", label: "SORT tracking", server: true },
  { op: "track-bytetrack", label: "ByteTrack tracking", server: true },
  { op: "stabilize", label: "Video stabilization", server: true },
  { op: "frame-interp", label: "Frame interpolation", server: true },
  { op: "action-recognize", label: "Action recognition", server: true },
  // Camera & 3D
  { op: "calibrate", label: "Camera calibration (intrinsics/extrinsics)", server: true },
  { op: "undistort", label: "Lens undistortion", server: true },
  { op: "epipolar", label: "Epipolar geometry (F/E matrix)", server: true },
  { op: "stereo-disparity", label: "Stereo matching & disparity", server: true },
  { op: "depth-defocus", label: "Depth from defocus", server: true },
  { op: "sfm", label: "Structure from Motion (SfM)", server: true },
  { op: "slam", label: "Visual SLAM trajectory", server: true },
  { op: "pointcloud", label: "Point cloud viewer (ICP, meshing)", server: true },
  { op: "photogrammetry", label: "Photogrammetry", server: true },
  { op: "nerf", label: "NeRF / Gaussian Splatting preview", server: true },
  { op: "panorama", label: "Panorama stitching", server: true },
  // Medical
  { op: "hu-window", label: "Hounsfield Unit windowing", params: [num("width", "Window width", 100, 4000, 50, 1500), num("level", "Window level", -1000, 1000, 50, -600)], server: true },
  { op: "dicom-meta", label: "DICOM loader & modality presets", server: true },
  { op: "modality", label: "Modality presets (X-ray, CT, MRI, USG, PET)", server: true },
  { op: "lesion-seg", label: "Organ / lesion segmentation", server: true },
  { op: "radiomics", label: "Radiomics feature extraction", server: true },
  // Remote sensing
  { op: "ndvi", label: "NDVI index", params: [sel("mode", "Index", ["ndvi", "ndwi"], "ndvi")], server: true },
  { op: "band-math", label: "Multispectral / hyperspectral band math", server: true },
  { op: "pansharpen", label: "Pan-sharpening", server: true },
  { op: "orthorectify", label: "Orthorectification / georeferencing", server: true },
  { op: "change-detect", label: "Change detection", server: true },
  { op: "sar-speckle", label: "SAR speckle filtering", server: true },
  // Industrial
  { op: "defect-detect", label: "Surface defect detection", server: true },
  { op: "anomaly", label: "Anomaly detection (PaDiM, PatchCore)", server: true },
  { op: "metrology", label: "Visual metrology (pixel-to-mm)", params: [num("pixel_to_mm", "mm per pixel", 0.001, 10, 0.01, 0.1)], server: true },
  { op: "bin-picking", label: "Bin-picking pose preview", server: true },
  // Biometrics
  { op: "face-detect", label: "Face detection", server: true },
  { op: "face-recognize", label: "Face recognition (ArcFace)", server: true },
  { op: "biometric-enhance", label: "Iris / fingerprint / palm enhancement", server: true },
  { op: "pose", label: "MediaPipe pose estimation", server: true },
  { op: "gaze", label: "Gaze tracking", server: true },
  { op: "crowd-count", label: "Crowd counting", server: true },
  // GenAI & media
  { op: "style-transfer", label: "Style transfer", server: true },
  { op: "colorize", label: "Image colorization", server: true },
  { op: "img2img", label: "pix2pix / CycleGAN image-to-image", server: true },
  { op: "diffusion", label: "Diffusion / text-to-image bridge", server: true },
  { op: "caption", label: "CLIP / BLIP captioning & VQA", server: true },
  { op: "stego-encode", label: "LSB steganography encode", params: [{ key: "message", label: "Message code", kind: "number", default: 0 }], server: true },
  { op: "stego-decode", label: "LSB steganography decode", server: true },
  { op: "codec-lossless", label: "Lossless codecs (RLE, Huffman, LZW, PNG, WebP)", params: [sel("format", "Format", ["png", "webp"], "png")], server: true },
  { op: "codec-lossy", label: "Lossy codecs (JPEG, JPEG2000, AVIF, HEIC)", params: [sel("format", "Format", ["jpg", "webp", "avif"], "jpg")], server: true },
  { op: "vector-quantize", label: "Vector quantization", params: [num("k", "K", 2, 64, 1, 8)], server: true },
  { op: "quality-metrics", label: "Quality metrics (PSNR, SSIM, MS-SSIM, VMAF, LPIPS)", server: true },
  { op: "augment", label: "Data augmentation pipeline", server: true },
  { op: "detection-metrics", label: "Detection metrics (IoU, mAP)", server: true },
  { op: "dataset-split", label: "Dataset split & cross-validation", server: true },
]
