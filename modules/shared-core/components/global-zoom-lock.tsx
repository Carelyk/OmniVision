"use client"

import * as React from "react"

/**
 * Blocks browser-level zoom (Ctrl/Cmd + wheel, pinch gestures) everywhere
 * except inside an explicit IsolatedCanvasViewport (`data-zoom-viewport`).
 */
export function GlobalZoomLock() {
  React.useEffect(() => {
    const insideViewport = (target: EventTarget | null) =>
      target instanceof Element && target.closest("[data-zoom-viewport]") !== null

    const onWheel = (e: WheelEvent) => {
      if ((e.ctrlKey || e.metaKey) && !insideViewport(e.target)) e.preventDefault()
    }
    const onGesture = (e: Event) => {
      if (!insideViewport(e.target)) e.preventDefault()
    }
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length > 1 && !insideViewport(e.target)) e.preventDefault()
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === "+" || e.key === "-" || e.key === "=" || e.key === "0")) {
        const target = e.target
        const typing =
          target instanceof HTMLInputElement ||
          target instanceof HTMLTextAreaElement ||
          target instanceof HTMLSelectElement ||
          (target instanceof HTMLElement && target.isContentEditable)
        if (!typing) e.preventDefault()
      }
    }

    window.addEventListener("wheel", onWheel, { passive: false })
    window.addEventListener("touchmove", onTouchMove, { passive: false })
    document.addEventListener("gesturestart", onGesture, { passive: false })
    document.addEventListener("gesturechange", onGesture, { passive: false })
    window.addEventListener("keydown", onKeyDown)
    return () => {
      window.removeEventListener("wheel", onWheel)
      window.removeEventListener("touchmove", onTouchMove)
      document.removeEventListener("gesturestart", onGesture)
      document.removeEventListener("gesturechange", onGesture)
      window.removeEventListener("keydown", onKeyDown)
    }
  }, [])
  return null
}
