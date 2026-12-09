import { motion } from 'motion/react'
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

export default function ToppingLayer({ topping, reduced, portion = 0 }: { topping: SolidTopping; reduced: boolean | null; portion?: number }) {
  const profile = profiles[topping.id]
  const pieces = layouts.get(topping.id) ?? []
  const scattered = profile.motion === 'scatter'
  const duration = profile.motion === 'lay' ? 0.34 : 0.28

  return <motion.div className="topping-layer" data-ingredient={topping.id} aria-hidden="true"
    style={{ zIndex: profile.depth }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: reduced ? 0 : .15 }}>
    {pieces.map((piece, index) => <motion.img className="topping-piece" key={index} alt=""
      src={toppingPhoto(topping.id, index % 3 !== 1)}
      style={{ left: (portion ? 100 - piece.x : piece.x) + '%', top: (portion ? 100 - piece.y : piece.y) + '%', width: piece.width + '%' }}
      initial={reduced ? false : { opacity: 0, scale: 1.19, x: piece.drift, y: -piece.drop, rotate: piece.rotation + (scattered ? 65 : 18) }}
      animate={{ opacity: 1, scale: 1, x: 0, y: 0, rotate: piece.rotation }}
      transition={{ duration: reduced ? 0 : duration, delay: reduced ? 0 : index / pieces.length * (scattered ? .42 : .31), ease: [0.22, 0.72, 0.36, 1] }}/>)}
  </motion.div>
}
