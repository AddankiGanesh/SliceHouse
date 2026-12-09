import { useEffect, useRef } from 'react'
import type { MotionValue } from 'motion/react'
import { MathUtils } from 'three'

// The two seams follow the underside of the slice and the rim of the pizza in this photo.
const seams = [
  [0, .29, .64], [.18, .29, .56], [.33, .29, .502], [.44, .289, .486],
  [.49, .296, .489], [.54, .294, .499], [.59, .293, .53], [.619, .288, .60],
  [.65, .287, .647], [.72, .283, .651], [.78, .279, .634], [.85, .276, .601],
  [.92, .272, .646], [1, .264, .70],
] as const

function seamAt(x: number, side: 1 | 2) {
  const index = seams.findIndex(([edge]) => edge >= x)
  if (index <= 0) return seams[index === 0 ? 0 : seams.length - 1][side]
  const before = seams[index - 1]
  const after = seams[index]
  return MathUtils.lerp(before[side], after[side], (x - before[0]) / (after[0] - before[0]))
}

export default function CheesePull({ image, progress }: { image: string; progress: MotionValue<number> }) {
  const photo = useRef<HTMLImageElement>(null)
  const drawing = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const fallback = photo.current
    const canvas = drawing.current
    const context = canvas?.getContext('2d')
    if (!fallback || !canvas || !context) return

    let frame = 0
    let ready = false

    function draw() {
      if (!fallback || !canvas || !context || !ready) return
      const { width, height } = canvas
      const sourceWidth = fallback.naturalWidth
      const sourceHeight = fallback.naturalHeight
      if (!width || !height || !sourceWidth || !sourceHeight) return

      context.clearRect(0, 0, width, height)
      const progressValue = MathUtils.smootherstep(progress.get(), 0, 1)
      const drop = Math.round(height * .165 * (1 - progressValue))

      if (drop === 0) {
        context.drawImage(fallback, 0, 0, width, height)
      } else {
        // Move the slice rigidly, stretch the cheese between the seams, and keep the pie grounded.
        const stripWidth = Math.max(2, Math.ceil(width / 225))
        for (let x = 0; x < width; x += stripWidth) {
          const endX = Math.min(width, x + stripWidth)
          const center = (x + endX) / (2 * width)
          const sourceX = x / width * sourceWidth
          const sourceSpan = (endX - x) / width * sourceWidth
          const top = Math.round(seamAt(center, 1) * height)
          const bottom = Math.round(seamAt(center, 2) * height)
          const sourceTop = top / height * sourceHeight
          const sourceBottom = bottom / height * sourceHeight
          const span = endX - x

          context.drawImage(fallback, sourceX, 0, sourceSpan, sourceTop, x, drop, span, top)
          context.drawImage(fallback, sourceX, sourceTop, sourceSpan, sourceBottom - sourceTop,
            x, top + drop, span, bottom - top - drop)
          context.drawImage(fallback, sourceX, sourceBottom, sourceSpan, sourceHeight - sourceBottom,
            x, bottom, span, height - bottom)
        }
      }

      canvas.dataset.ready = 'true'
      fallback.style.visibility = 'hidden'
    }

    function requestDraw() {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(draw)
    }

    function updatePhoto() {
      ready = Boolean(fallback?.naturalWidth)
      requestDraw()
    }

    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return
      const density = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = Math.round(entry.contentRect.width * density)
      canvas.height = Math.round(entry.contentRect.height * density)
      requestDraw()
    })
    observer.observe(canvas)
    fallback.addEventListener('load', updatePhoto)
    const stop = progress.on('change', requestDraw)
    if (fallback.complete) updatePhoto()

    return () => {
      stop()
      observer.disconnect()
      fallback.removeEventListener('load', updatePhoto)
      fallback.style.visibility = ''
      cancelAnimationFrame(frame)
    }
  }, [image, progress])

  return <>
    <img ref={photo} src={image} alt="" fetchPriority="high"/>
    <canvas ref={drawing} className="cheese-canvas" aria-hidden="true"/>
  </>
}
