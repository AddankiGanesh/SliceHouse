import { Component, lazy, Suspense, useRef } from 'react'
import type { ReactNode } from 'react'
import { motion, useInView, useReducedMotion, useScroll, useSpring, useTransform } from 'motion/react'
import { asset } from './menu'
import type { MenuCategory } from './menu'

const KitchenScene = lazy(() => import('./KitchenScene'))

function KitchenStill() {
  return <div className="kitchen-still"><img src={asset('garden')} alt="" loading="lazy"/></div>
}

class KitchenFallback extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    return this.state.failed ? <KitchenStill/> : this.props.children
  }
}

export default function KitchenStory({ onCategory }: { onCategory: (category: MenuCategory) => void }) {
  const section = useRef<HTMLElement>(null)
  const reduced = useReducedMotion()
  const near = useInView(section, { margin: '300px 0px', once: true })
  const { scrollYProgress } = useScroll({ target: section, offset: ['start start', 'end end'] })
  const progress = useSpring(scrollYProgress, { stiffness: 80, damping: 24, mass: .8 })
  const prep = useTransform(progress, [0, .06, .24, .31], [1, 1, 1, 0])
  const bake = useTransform(progress, [.36, .45, .61, .68], [0, 1, 1, 0])
  const serve = useTransform(progress, [.74, .84, 1], [0, 1, 1])

  return <section className={'kitchen-story' + (reduced ? ' kitchen-reduced' : '')} ref={section} aria-label="From dough to table">
    <div className="kitchen-viewport">
    <div className="kitchen-scene" aria-hidden="true">
      {near && !reduced
        ? <KitchenFallback><Suspense fallback={<KitchenStill/>}><KitchenScene progress={progress}/></Suspense></KitchenFallback>
        : <KitchenStill/>}
    </div>
    <div className="wrap kitchen-overlays">
      {!reduced && <div className="kitchen-beats" aria-hidden="true">
        <motion.span style={{ opacity: prep }}>Good things<br/>start from scratch.</motion.span>
        <motion.span style={{ opacity: bake }}>A little fire.<br/>A lot of flavour.</motion.span>
        <motion.span style={{ opacity: serve }}>From our oven.<br/>To your first slice.</motion.span>
      </div>}
      <div className="kitchen-links">
        <a className="kitchen-menu-link" href="#menu" onClick={() => onCategory('all')}>Go to menu <span aria-hidden="true">↗</span></a>
        <a className="button kitchen-combos" href="#menu" onClick={() => onCategory('combos')}>View combos</a>
      </div>
    </div>
    </div>
  </section>
}
