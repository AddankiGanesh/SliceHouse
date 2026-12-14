import { Component, lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { motion, useMotionValueEvent, useInView, useReducedMotion, useScroll, useSpring, useTransform } from 'motion/react'
import { asset } from './menu'

const KitchenScene = lazy(() => import('./KitchenScene'))

function KitchenStill({ onReady }: { onReady?: () => void }) {
  return <div className="kitchen-still"><img src={asset('cheese-pull-hero')} alt="" fetchPriority="high"
    decoding="async" onLoad={onReady} onError={onReady}/></div>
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

const chapters = [
  [0, 'Dough', 'It starts', 'with dough.'],
  [.105, 'Tomato', 'Tomato', 'sauce.'],
  [.19, 'Mozzarella', 'Fresh', 'mozzarella.'],
  [.275, 'Toppings', 'A little', 'colour.'],
  [.405, 'Oven', 'Into', 'the fire.'],
  [.655, 'Table', 'Hot out', 'of the oven.'],
  [.825, 'First slice', 'Make it', 'stretch.'],
] as const

export default function KitchenStory() {
  const section = useRef<HTMLElement>(null)
  const reduced = useReducedMotion()
  const near = useInView(section, { margin: '300px 0px', once: true })
  const { scrollYProgress } = useScroll({ target: section, offset: ['start start', 'end end'] })
  const progress = useSpring(scrollYProgress, { stiffness: 120, damping: 24, mass: .65 })
  const [step, setStep] = useState(0)
  const [heroReady, setHeroReady] = useState(false)
  const [sceneReady, setSceneReady] = useState(false)
  useEffect(() => {
    if (!heroReady || !near || reduced) return
    if (typeof window.requestIdleCallback === 'function') {
      const idle = window.requestIdleCallback(() => setSceneReady(true), { timeout: 900 })
      return () => window.cancelIdleCallback(idle)
    }
    const timer = window.setTimeout(() => setSceneReady(true), 200)
    return () => window.clearTimeout(timer)
  }, [heroReady, near, reduced])
  useMotionValueEvent(progress, 'change', value => {
    setStep(chapters.reduce<number>((last, [start], index) => value >= start ? index : last, 0))
  })
  const backgroundColor = useTransform(progress,
    [0, .09, .12, .175, .205, .26, .29, .36, .46, .64, .76, .84, .98],
    ['#fff1da', '#fff1da', '#a82c1c', '#a82c1c', '#ffedcb', '#ffedcb', '#22533d', '#22533d',
      '#25120c', '#25120c', '#57362a', '#57362a', '#24140f'])
  const [, label, line, accent] = chapters[reduced ? 6 : step]

  return <section className={'kitchen-story' + (reduced ? ' kitchen-reduced' : '')} ref={section} aria-label="From dough to table">
    <motion.div className="kitchen-viewport" data-stage={step} style={{ backgroundColor }}>
      <div className="kitchen-scene" aria-hidden="true">
        {sceneReady && !reduced
          ? <KitchenFallback><Suspense fallback={<KitchenStill/>}><KitchenScene progress={progress}/></Suspense></KitchenFallback>
          : <KitchenStill onReady={() => setHeroReady(true)}/>}
      </div>
      <div className="wrap chapter">
        <motion.div key={label} initial={reduced ? false : { opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .28, ease: 'easeOut' }}>
          <strong>{reduced ? 'SLICE HOUSE' : '0' + (step + 1) + ' / 07  /  ' + label}</strong>
          <h1>{line}<br/><em>{accent}</em></h1>
        </motion.div>
        <a className="button" href="#/menu">Order now <span aria-hidden="true">&rarr;</span></a>
      </div>
      {!reduced && <div className="wrap journey-track">
        <span>{step === 6 ? 'Enjoy your slice' : 'Scroll to cook \u2193'}</span>
        <div><motion.i style={{ scaleX: progress }}/></div>
        <a href="#/deals">View deals &#8599;</a>
      </div>}
    </motion.div>
  </section>
}
