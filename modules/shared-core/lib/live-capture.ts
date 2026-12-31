export type CaptureKind = "webcam" | "screen"

export interface CaptureSession {
  kind: CaptureKind
  stream: MediaStream
  stop: () => void
}

export async function startWebcamCapture(): Promise<CaptureSession> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("getUserMedia is unavailable in this browser.")
  const stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 } }, audio: false })
  return {
    kind: "webcam",
    stream,
    stop: () => {
      for (const track of stream.getTracks()) track.stop()
    },
  }
}

export async function startScreenCapture(): Promise<CaptureSession> {
  if (!navigator.mediaDevices?.getDisplayMedia) throw new Error("getDisplayMedia is unavailable in this browser.")
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 15 } }, audio: false })
  return {
    kind: "screen",
    stream,
    stop: () => {
      for (const track of stream.getTracks()) track.stop()
    },
  }
}

export interface RawFrame {
  width: number
  height: number
  data: Uint8ClampedArray
}

export function grabFrame(video: HTMLVideoElement, targetWidth: number): RawFrame | null {
  const vw = video.videoWidth
  const vh = video.videoHeight
  if (!vw || !vh) return null
  const scale = Math.min(1, targetWidth / vw)
  const width = Math.max(2, Math.round(vw * scale))
  const height = Math.max(2, Math.round(vh * scale))
  const canvas = document.createElement("canvas")
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext("2d", { willReadFrequently: true })
  if (!ctx) return null
  ctx.drawImage(video, 0, 0, width, height)
  const image = ctx.getImageData(0, 0, width, height)
  return { width, height, data: image.data }
}

export function frameToCanvas(frame: RawFrame, canvas: HTMLCanvasElement) {
  if (canvas.width !== frame.width) canvas.width = frame.width
  if (canvas.height !== frame.height) canvas.height = frame.height
  const ctx = canvas.getContext("2d")
  if (!ctx) return
  ctx.putImageData(new ImageData(new Uint8ClampedArray(frame.data), frame.width, frame.height), 0, 0)
}

export function createWebmRecorder(canvas: HTMLCanvasElement, fps = 15): { record: () => void; stop: () => Promise<Blob> } | null {
  if (typeof MediaRecorder === "undefined" || typeof canvas.captureStream !== "function") return null
  const stream = canvas.captureStream(fps)
  const mime = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"].find((type) => MediaRecorder.isTypeSupported(type))
  const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined)
  const chunks: Blob[] = []
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data)
  }
  let stopped: Promise<Blob> | null = null
  return {
    record: () => recorder.start(),
    stop: () => {
      if (stopped) return stopped
      stopped = new Promise<Blob>((resolve) => {
        recorder.onstop = () => {
          for (const track of stream.getTracks()) track.stop()
          resolve(new Blob(chunks, { type: mime ?? "video/webm" }))
        }
        if (recorder.state !== "inactive") recorder.stop()
        else resolve(new Blob(chunks, { type: mime ?? "video/webm" }))
      })
      return stopped
    },
  }
}
