import { motion } from 'motion/react'
import { useEffect, useState } from 'react'
import type { CSSProperties } from 'react'
import { toppingPhoto } from './menu'
import type { SolidTopping } from './menu'

type Ingredient = SolidTopping['id']
type Profile = {
  count: number
  width: number
  rings: readonly number[]
  depth: number
  motion: 'lay' | 'drop' | 'scatter'
}

const profiles = {
  mozzarella: { count: 24, width: 6.2, rings: [8, 17, 26, 35, 39], depth: 1, motion: 'drop' },
  tomato: { count: 10, width: 10.2, rings: [14, 30, 36], depth: 1, motion: 'lay' },
  olives: { count: 22, width: 4.8, rings: [9, 21, 32, 39], depth: 2, motion: 'scatter' },
  mushroom: { count: 12, width: 11, rings: [13, 25, 35], depth: 1, motion: 'lay' },
  pepper: { count: 15, width: 10.5, rings: [10, 22, 33, 38], depth: 2, motion: 'lay' },
  jalapeno: { count: 16, width: 6.4, rings: [14, 24, 35], depth: 2, motion: 'scatter' },
  onion: { count: 14, width: 11, rings: [12, 26, 35], depth: 2, motion: 'lay' },
  basil: { count: 7, width: 10.5, rings: [13, 25, 36], depth: 4, motion: 'lay' },
  chicken: { count: 14, width: 8.6, rings: [11, 23, 34, 38], depth: 3, motion: 'drop' },
  'meat-pepperoni': { count: 15, width: 11.5, rings: [8, 19, 33], depth: 1, motion: 'lay' },
  corn: { count: 36, width: 3.5, rings: [5, 14, 23, 31, 39], depth: 2, motion: 'scatter' },
  parmesan: { count: 21, width: 4.8, rings: [9, 19, 29, 38], depth: 5, motion: 'scatter' },
  gouda: { count: 12, width: 6, rings: [12, 26, 36], depth: 5, motion: 'drop' },
  paneer: { count: 14, width: 8.4, rings: [8, 23, 35], depth: 3, motion: 'drop' },
} satisfies Record<Ingredient, Profile>

type Piece = { x: number; y: number; width: number; rotation: number; drift: number; drop: number }

function seededRandom(id: Ingredient) {
  let state = Array.from(id).reduce((seed, letter) => Math.imul(seed, 31) + letter.charCodeAt(0), 17)
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
}

function layOutIngredient(id: Ingredient, profile: Profile): Piece[] {
  const random = seededRandom(id)
  const pieces: Piece[] = []
  const ringWeights = profile.rings.flatMap((radius, index) => Array<number>(index + 1).fill(radius))
  const phase = random() * Math.PI * 2

  for (let index = 0; index < profile.count; index++) {
    // A stable layout keeps every piece in place when other ingredients change.
    let best = { x: 50, y: 50, clearance: -1 }
    const width = profile.width * (0.83 + random() * 0.37)
    const ring = ringWeights[Math.floor(index * ringWeights.length / profile.count) % ringWeights.length]
    for (let attempt = 0; attempt < 14; attempt++) {
      const radius = Math.min(41 - width * .47, ring + (random() - 0.5) * (profile.motion === 'scatter' ? 11 : 6))
      const angle = phase + index * 2.4 + (random() - 0.5) * 2.8 + attempt * 0.37
      const x = 50 + Math.cos(angle) * radius
      const y = 50 + Math.sin(angle) * radius
      const clearance = pieces.reduce((nearest, piece) =>
        Math.min(nearest, (x - piece.x) ** 2 + (y - piece.y) ** 2), Infinity)
      if (clearance > best.clearance) best = { x, y, clearance }
    }
    pieces.push({
      x: best.x,
      y: best.y,
      width,
      rotation: random() * 360,
      drift: (random() - 0.5) * (profile.motion === 'scatter' ? 150 : 26),
      drop: (profile.motion === 'lay' ? 13 : profile.motion === 'drop' ? 32 : 43) + random() * 10,
    })
  }
  return pieces
}

const layouts = new Map(
  (Object.keys(profiles) as Ingredient[]).map((id) => [id, layOutIngredient(id, profiles[id])]),
)

const decodedPhotos = new Map<string, Promise<void>>()

function preparePhoto(src: string) {
  const cached = decodedPhotos.get(src)
  if (cached) return cached
  const photo = new Image()
  photo.src = src
  const ready = photo.decode().catch(() => { decodedPhotos.delete(src) })
  decodedPhotos.set(src, ready)
  return ready
}

export default function ToppingLayer({ topping, reduced, portion = 0 }: { topping: SolidTopping; reduced: boolean | null; portion?: number }) {
  const profile = profiles[topping.id]
  const pieces = layouts.get(topping.id) ?? []
  const scattered = profile.motion === 'scatter'
  const [ready, setReady] = useState(false)

  useEffect(() => {
    if (reduced) return
    let active = true
    void Promise.all([preparePhoto(toppingPhoto(topping.id)), preparePhoto(toppingPhoto(topping.id, false))]).then(() => {
      if (active) setReady(true)
    })
    return () => { active = false }
  }, [topping.id, reduced])

  const entryClass = reduced ? '' : ready ? ' topping-enter' : ' topping-pending'
  return <motion.div className={'topping-layer' + entryClass} data-ingredient={topping.id} aria-hidden="true"
    style={{ zIndex: profile.depth }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: reduced ? 0 : .15 }}>
    {pieces.map((piece, index) => {
      const rotation = topping.id === 'mozzarella' ? portion * 2.39996 : portion ? Math.PI : 0
      const x = piece.x - 50
      const y = piece.y - 50
      return <img className="topping-piece" key={index} alt=""
      src={toppingPhoto(topping.id, index % 3 !== 1)}
      style={{
        left: (50 + x * Math.cos(rotation) - y * Math.sin(rotation)) + '%',
        top: (50 + x * Math.sin(rotation) + y * Math.cos(rotation)) + '%',
        width: piece.width + '%',
        '--piece-angle': piece.rotation + 'deg',
        '--piece-turn': (piece.rotation + (scattered ? 25 : 12)) + 'deg',
        '--piece-drift': piece.drift * .35 + 'px',
        '--piece-drop': -piece.drop + 'px',
        '--piece-delay': index / pieces.length * (scattered ? .25 : .16) + 's',
      } as CSSProperties}/>
    })}
  </motion.div>
}
