import { useLayoutEffect, useRef, useState } from 'react'
import type { OsProduct } from './data'

// A product's interface capture, in several widths (480, 960, 1440 and the
// full 1720 or more) so each screen loads the right one, up to 3x. The
// browser picks from the width the image really has on the page, which grows
// when its window goes full screen.
const WIDTHS = [480, 960, 1440]

export default function Shot({ product }: { product: OsProduct }) {
  const ref = useRef<HTMLImageElement>(null)
  const [width, setWidth] = useState(476)

  useLayoutEffect(() => {
    const el = ref.current!
    const measure = () => {
      const w = Math.ceil(el.clientWidth / 20) * 20
      if (w) setWidth(w)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const srcSet = [...WIDTHS.map((w) => `${product.shot.replace('.webp', `-${w}.webp`)} ${w}w`), `${product.shot} ${product.shotWidth}w`].join(', ')
  return <img ref={ref} className="os-shot" sizes={`${width}px`} srcSet={srcSet} src={product.shot} alt={`${product.name} interface`} />
}
