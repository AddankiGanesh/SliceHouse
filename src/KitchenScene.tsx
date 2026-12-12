import { Canvas, useFrame, useLoader, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import { useMotionValueEvent } from 'motion/react'
import type { MotionValue } from 'motion/react'
import { Color, DoubleSide, ExtrudeGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, Path, Shape, SRGBColorSpace, Texture, TextureLoader, TorusGeometry, Vector3 } from 'three'
import { asset } from './menu'

const TAU = Math.PI * 2
const SLICE = TAU / 8
const scrollStep = (value: number, from: number, to: number) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)))
  return t * t * (3 - 2 * t)
}
const golden = new Color('#d88334')
const bakedCrustColor = new Color('#dbab73')
const raw = new Color('#f4c88d')
const soft = new Color('#fff3c4')
const melted = new Color('#f4ae3d')
const UP = new Vector3(0, 1, 0)

class FoodTextureLoader extends TextureLoader {
  override load(...args: Parameters<TextureLoader['load']>) {
    const texture = super.load(...args)
    texture.colorSpace = SRGBColorSpace
    return texture
  }
}

function Block({ at, size, color, map }: {
  at: [number, number, number]; size: [number, number, number]; color: string; map?: Texture
}) {
  return <mesh position={at} receiveShadow castShadow>
    <boxGeometry args={size}/><meshStandardMaterial color={color} map={map} roughness={.84}/>
  </mesh>
}

function makeOven() {
  const shell = new Shape()
  shell.moveTo(-1.60, 0)
  shell.lineTo(1.60, 0)
  shell.lineTo(1.60, .54)
  shell.absarc(0, .54, 1.60, 0, Math.PI, false)
  shell.lineTo(-1.60, 0)
  const opening = new Path()
  opening.moveTo(-1.14, .12)
  opening.lineTo(-1.14, .51)
  opening.absarc(0, .51, 1.14, Math.PI, 0, true)
  opening.lineTo(1.14, .12)
  opening.closePath()
  shell.holes.push(opening)
  const geometry = new ExtrudeGeometry(shell, { depth: 2.8, bevelEnabled: true, bevelSegments: 3,
    steps: 1, bevelSize: .06, bevelThickness: .04, curveSegments: 36 })
  const uv = geometry.getAttribute('uv')
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 3.5 + .5, uv.getY(i) / 2.5)
  return geometry
}

function makeCrust(arc: number) {
  const geometry = new TorusGeometry(.94, .095, 14, 96, arc)
  const positions = geometry.getAttribute('position')
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i)
    const y = positions.getY(i)
    const a = Math.atan2(y, x)
    const swell = 1 + .022 * Math.sin(a * 7) + .012 * Math.sin(a * 13)
    positions.setXYZ(i, x * swell, y * swell, positions.getZ(i) * (1 + .18 * Math.sin(a * 9)))
  }
  geometry.computeVertexNormals()
  return geometry
}

const toppings = Array.from({ length: 58 }, (_, index) => {
  const angle = index * 2.39996 % TAU
  const r = .83 * Math.sqrt((index + .5) / 58)
  return { angle, r, slice: angle < SLICE, cheese: index % 3 !== 0, delay: (index % 11) * .007 }
})

function Kitchen({ progress }: { progress: MotionValue<number> }) {
  const pizza = useRef<Group>(null)
  const slice = useRef<Group>(null)
  const dough = useRef<MeshStandardMaterial>(null)
  const crust = useRef<MeshStandardMaterial>(null)
  const cheese = useRef<MeshStandardMaterial>(null)
  const sliceCheese = useRef<MeshStandardMaterial>(null)
  const bakedSurface = useRef<MeshBasicMaterial>(null)
  const bakedSlice = useRef<MeshBasicMaterial>(null)
  const bakedPhoto = useLoader(FoodTextureLoader, asset('garden'))
  const sauce = useRef<Group>(null)
  const toppingMeshes = useRef<(Mesh | null)[]>([])
  const peel = useRef<Group>(null)
  const ovenLight = useRef<import('three').PointLight>(null)
  const steam = useRef<Group>(null)
  const flames = useRef<Group>(null)
  const crustMaterial = useRef<MeshStandardMaterial>(null)
  const sliceCrustMaterial = useRef<MeshStandardMaterial>(null)
  const materials = useLoader(FoodTextureLoader, asset('kitchen-materials'))
  const materialMaps = useMemo(() => [[0, .5], [.5, .5], [0, 0], [.5, 0]].map(([x, y]) => {
    const map = materials.clone()
    map.repeat.set(.5, .5)
    map.offset.set(x, y)
    map.needsUpdate = true
    return map
  }), [materials])
  const ovenGeometry = useMemo(() => makeOven(), [])
  const wholeCrust = useMemo(() => makeCrust(TAU - SLICE), [])
  const sliceCrust = useMemo(() => makeCrust(SLICE), [])
  useEffect(() => () => {
    materialMaps.forEach(map => map.dispose())
    ovenGeometry.dispose()
    wholeCrust.dispose()
    sliceCrust.dispose()
  }, [materialMaps, ovenGeometry, wholeCrust, sliceCrust])
  const point = useMemo(() => new Vector3(), [])
  const basePoint = useMemo(() => new Vector3(), [])
  const direction = useMemo(() => new Vector3(), [])
  const strands = useRef<Group>(null)
  const soda = useRef<Group>(null)
  const bubbles = useRef<Group>(null)
  const bottle = useRef<Group>(null)
  const stream = useRef<Mesh>(null)
  const foam = useRef<Mesh>(null)
  const cakeTop = useRef<Group>(null)
  const chocolate = useRef<Mesh>(null)
  const spoon = useRef<Group>(null)
  const invalidate = useThree(state => state.invalidate)
  useMotionValueEvent(progress, 'change', invalidate)

  useFrame(({ camera, size }) => {
    const p = progress.get()
    const knead = scrollStep(p, .01, .15)
    const toOven = scrollStep(p, .32, .50)
    const intoOven = scrollStep(p, .43, .55)
    const bake = scrollStep(p, .53, .64)
    const outOfOven = scrollStep(p, .62, .71)
    const toTable = scrollStep(p, .69, .81)
    const pull = scrollStep(p, .81, .94)
    const pour = scrollStep(p, .85, .98)
    const dessert = scrollStep(p, .89, 1)
    const x = -4.5 + 4.5 * toOven + 4.65 * toTable
    const z = .67 - 1.98 * intoOven + 1.98 * outOfOven
    const y = .99 + .08 * toOven + .005 * toTable
    pizza.current?.position.set(x, y, z)
    pizza.current?.scale.set(.64 + .36 * knead, 1.9 - .9 * knead, .70 + .30 * knead)
    dough.current?.color.copy(raw).lerp(golden, bake)
    if (crustMaterial.current) {
      crustMaterial.current.color.copy(raw).lerp(bakedCrustColor, bake)
      const crustMap = bake > .04 ? materialMaps[3] : null
      if (crustMaterial.current.map !== crustMap) {
        crustMaterial.current.map = crustMap
        crustMaterial.current.needsUpdate = true
      }
    }
    if (sliceCrustMaterial.current) {
      sliceCrustMaterial.current.color.copy(raw).lerp(bakedCrustColor, bake)
      const crustMap = bake > .04 ? materialMaps[3] : null
      if (sliceCrustMaterial.current.map !== crustMap) {
        sliceCrustMaterial.current.map = crustMap
        sliceCrustMaterial.current.needsUpdate = true
      }
    }
    crust.current?.color.copy(raw).lerp(golden, bake)
    cheese.current?.color.copy(soft).lerp(melted, bake)
    sliceCheese.current?.color.copy(soft).lerp(melted, bake)

    if (bakedSurface.current) bakedSurface.current.opacity = bake
    if (bakedSlice.current) bakedSlice.current.opacity = bake

    const spread = scrollStep(p, .10, .19)
    if (sauce.current) {
      sauce.current.visible = spread > 0
      sauce.current.scale.set(spread, 1, spread)
    }
    const toppingStart = .16
    for (const [i, item] of toppings.entries()) {
      const piece = toppingMeshes.current[i]
      if (!piece) continue
      const fall = scrollStep(p, toppingStart + item.delay, toppingStart + item.delay + .105)
      piece.visible = fall > 0
      piece.position.y = .165 + 1.30 * (1 - fall)
      piece.rotation.z = (1 - fall) * (i % 3 - 1) * .8
      piece.scale.setScalar((.4 + .60 * fall) * (1 - bake))
      if (item.cheese) piece.scale.y *= 1 - .84 * bake
    }

    if (peel.current) {
      peel.current.visible = p > .29 && p < .84
      peel.current.position.set(x, y - .12, z + (1 - toOven) * 1.9 + scrollStep(p, .78, .84) * 2.0)
    }
    slice.current?.position.set(.14 * pull, .92 * pull, .22 * pull)
    slice.current?.rotation.set(.06 * pull, 0, -.18 * pull)
    if (strands.current) {
      strands.current.visible = pull > .025
      for (const [i, strand] of strands.current.children.entries()) {
        const angle = .13 + i * .085
        const r = .32 + (i % 3) * .14
        const tip = point.set(Math.sin(angle) * r + .14 * pull, .165 + .91 * pull, Math.cos(angle) * r + .22 * pull)
        const base = basePoint.set(Math.sin(angle + .12) * r, .155, Math.cos(angle + .12) * r)
        const length = direction.copy(tip).sub(base)
        const strandLength = length.length()
        strand.position.copy(base).lerp(tip, .5)
        strand.quaternion.setFromUnitVectors(UP, direction.normalize())
        strand.scale.set(1 - .45 * pull, strandLength, 1 - .45 * pull)
      }
    }

    const liquidHeight = .97 + .47 * pour
    soda.current?.scale.set(1, .08 + .92 * pour, 1)
    if (foam.current) {
      foam.current.visible = pour > .015
      foam.current.position.y = liquidHeight
    }
    if (bottle.current) {
      const tilt = scrollStep(p, .81, .88)
      bottle.current.visible = tilt > .04
      bottle.current.position.set(.20 + .31 * (1 - tilt), 2.08 + .30 * (1 - tilt), .014)
      bottle.current.rotation.z = .86 + tilt * .49
    }
    if (stream.current) {
      stream.current.visible = p > .85 && p < .994
      const pourTop = 1.99
      stream.current.position.y = (pourTop + liquidHeight) / 2
      stream.current.scale.y = pourTop - liquidHeight
    }
    if (bubbles.current) {
      bubbles.current.visible = pour > .03
      bubbles.current.children.forEach((bubble, i) => {
        bubble.position.y = .99 + ((i * .23 + pour * 5.2) % 1) * .44 * pour
      })
    }
    if (cakeTop.current) {
      cakeTop.current.position.x = dessert * .17
      cakeTop.current.position.y = dessert * .12
      cakeTop.current.rotation.z = -.24 * dessert
    }
    if (chocolate.current) {
      chocolate.current.visible = dessert > .02
      chocolate.current.scale.set(.65 + dessert * .35, .28, .22 + dessert * .78)
    }
    spoon.current?.position.set(6.18, 1.76 - dessert * .54, 1.24 - dessert * .50)
    spoon.current?.rotation.set(.23 + dessert * .27, 0, -.21)
    const travel = scrollStep(p, .28, .48)
    const dining = scrollStep(p, .68, .84)
    const closeUp = scrollStep(p, .84, .98)
    const narrow = size.width < size.height
    const preparationHeight = 4.8 - 1.7 * travel
    camera.position.set(x + .25 + .65 * dining - .40 * closeUp,
      preparationHeight + .15 * dining, z + (narrow ? 6.4 : 3.8) + .25 * travel - .75 * closeUp)
    camera.lookAt(x + .13 * dining, 1.05 + .32 * closeUp, z - .13)
    if (ovenLight.current) ovenLight.current.intensity = 5 + 1.2 * Math.sin(p * 153)
    if (flames.current) flames.current.children.forEach((flame, i) => {
      flame.scale.set(.075, .22 + .11 * Math.sin(p * 135 + i * 2.4), .085)
      flame.rotation.z = .15 * Math.sin(p * 157 + i * 3)
    })
    if (steam.current) {
      steam.current.visible = p > .65
      steam.current.position.set(x, y + .15, z)
      steam.current.children.forEach((puff, i) => {
        const rise = ((p * 2.5 + i * .19) % 1)
        puff.position.set(Math.sin(i * 3 + p * 8) * .28, .3 + rise * .95, Math.cos(i * 2.4) * .24)
        puff.scale.setScalar(.08 + rise * .17)
        const material = (puff as Mesh).material as MeshBasicMaterial
        material.opacity = .075 * Math.sin(rise * Math.PI)
      })
    }
  })

  function pizzaToppings(raised: boolean) {
    return toppings.map(({ angle, r, slice, cheese }, i) => {
      if (slice !== raised) return null
      return <mesh key={i} ref={mesh => { toppingMeshes.current[i] = mesh }} position={[Math.sin(angle) * r, .165, Math.cos(angle) * r]}
        rotation={[0, angle, cheese ? .12 : 0]}>
        {cheese ? <boxGeometry args={[.13, .028, .042]}/> : <cylinderGeometry args={[.072, .076, .028, 12]}/>}
        <meshStandardMaterial color={cheese ? '#ffe6a8' : i % 4 === 0 ? '#446326' : '#a92916'}/>
      </mesh>
    })
  }

  return <>
    <color attach="background" args={['#1b1510']}/>
    <fog attach="fog" args={['#1b1510', 6, 19]}/>
    <ambientLight intensity={.72} color="#fff3dd"/>
    <directionalLight position={[-2, 6, 4]} intensity={2.5} color="#ffecd5" castShadow
      shadow-mapSize={[1024, 1024]} shadow-camera-left={-8} shadow-camera-right={8}
      shadow-camera-top={5} shadow-camera-bottom={-5} shadow-normalBias={.035}/>
    <pointLight ref={ovenLight} color="#ff651d" position={[0, 1.54, -2.21]} intensity={7} distance={3.5}/>
    <Block at={[0, -.15, 0]} size={[17, .3, 12]} color="#53423a" map={materialMaps[1]}/>
    <Block at={[0, 2.1, -3.48]} size={[16, 4.2, .22]} color="#867061" map={materialMaps[2]}/>
    <Block at={[-4.5, .75, .47]} size={[3.8, .32, 2.5]} color="#f3e2c6" map={materialMaps[0]}/>
    <Block at={[-4.5, .36, .47]} size={[3.65, .72, 2.35]} color="#4c2920"/>
    <Block at={[5.05, .76, .55]} size={[4.6, .31, 2.35]} color="#cca17a" map={materialMaps[1]}/>
    <Block at={[5.05, .36, .55]} size={[4.45, .72, 2.23]} color="#542e22"/>
    <Block at={[0, .49, -1.62]} size={[3.1, .98, 3.35]} color="#673723"/>
    <Block at={[0, 1.035, -1.67]} size={[3, .17, 3.2]} color="#c88c5d"/>
    <Block at={[0, 1.65, -3.0]} size={[2.74, 1.20, .34]} color="#291512"/>
    <mesh geometry={ovenGeometry} position={[0, .94, -.12]} rotation={[0, Math.PI, 0]} castShadow receiveShadow>
      <meshStandardMaterial map={materialMaps[2]} color="#bc8c71" roughness={.95}/>
    </mesh>
    <group ref={flames}>
      {Array.from({ length: 9 }, (_, i) => <group key={i} position={[-.80 + i * .20, 1.15, -2.65]}>
        <mesh position={[0, .2, 0]}>
          <sphereGeometry args={[1, 12, 12]}/>
          <meshStandardMaterial color="#e85b0a" emissive="#fa5b04" emissiveIntensity={1.8} transparent opacity={.75}/>
        </mesh>
      </group>)}
    </group>
    <group ref={peel}>
      <mesh><cylinderGeometry args={[1.10, 1.10, .045, 36]}/><meshStandardMaterial color="#bec3c2" metalness={.62} roughness={.32}/></mesh>
      <Block at={[0, 0, 1.49]} size={[.17, .09, 1.55]} color="#977144" map={materialMaps[1]}/>
    </group>
    <group ref={steam}>
      {Array.from({ length: 8 }, (_, i) => <mesh key={i}>
        <sphereGeometry args={[1, 12, 10]}/><meshBasicMaterial color="#fcf4e4" transparent opacity={.05} depthWrite={false}/>
      </mesh>)}
    </group>
    <group ref={pizza}>
      <mesh castShadow><cylinderGeometry args={[1.02, .99, .19, 56, 1, false, SLICE, TAU - SLICE]}/><meshStandardMaterial ref={dough} color="#f4c88d"/></mesh>
      <mesh geometry={wholeCrust} rotation={[-Math.PI / 2, 0, SLICE - Math.PI / 2]} position={[0, .08, 0]} castShadow>
        <meshStandardMaterial ref={crustMaterial} map={materialMaps[3]} color="#f4c88d" roughness={.88}/>
      </mesh>
      <group ref={sauce}>
        <mesh position={[0, .108, 0]}><cylinderGeometry args={[.89, .89, .024, 56, 1, false, SLICE, TAU - SLICE]}/><meshStandardMaterial color="#bc3920"/></mesh>
        <mesh position={[0, .135, 0]}><cylinderGeometry args={[.85, .85, .02, 56, 1, false, SLICE, TAU - SLICE]}/><meshStandardMaterial ref={cheese} color="#fff3c4"/></mesh>
      </group>
      {pizzaToppings(false)}
      <mesh position={[0, .173, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[1.08, 64, SLICE - Math.PI / 2, TAU - SLICE]}/>
        <meshBasicMaterial ref={bakedSurface} map={bakedPhoto} transparent opacity={0} depthWrite={false} toneMapped={false}/>
      </mesh>
      <group ref={slice}>
        <mesh geometry={sliceCrust} rotation={[-Math.PI / 2, 0, -Math.PI / 2]} position={[0, .08, 0]} castShadow>
          <meshStandardMaterial ref={sliceCrustMaterial} map={materialMaps[3]} color="#f4c88d" roughness={.88}/>
        </mesh>
        <mesh castShadow><cylinderGeometry args={[1.02, .99, .19, 12, 1, false, 0, SLICE]}/><meshStandardMaterial ref={crust} color="#f4c88d"/></mesh>
        <mesh position={[0, .134, 0]}><cylinderGeometry args={[.85, .85, .025, 12, 1, false, 0, SLICE]}/><meshStandardMaterial ref={sliceCheese} color="#fff3c4"/></mesh>
        {pizzaToppings(true)}
        <mesh position={[0, .173, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[1.08, 16, -Math.PI / 2, SLICE]}/>
          <meshBasicMaterial ref={bakedSlice} map={bakedPhoto} transparent opacity={0} depthWrite={false} toneMapped={false}/>
        </mesh>
      </group>
      <group ref={strands}>
        {Array.from({ length: 7 }, (_, i) => <mesh key={i}>
          <cylinderGeometry args={[.019 - i * .001, .024, 1, 8]}/>
          <meshStandardMaterial color="#ffd16a" roughness={.38}/>
        </mesh>)}
      </group>
    </group>
    <group position={[4.65, .938, .67]}>
      <mesh receiveShadow><cylinderGeometry args={[1.13, 1.17, .058, 48]}/><meshStandardMaterial map={materialMaps[1]} color="#c49c71" roughness={.85}/></mesh>
      <Block at={[-1.35, 0, 0]} size={[.7, .058, .37]} color="#c49c71" map={materialMaps[1]}/>
    </group>
    <group position={[5.89, 0, -.03]}>
      <mesh position={[0, 1.24, 0]}><cylinderGeometry args={[.235, .19, .63, 32, 1, true]}/>
        <meshStandardMaterial color="#dfecdf" transparent opacity={.24} roughness={.11} side={DoubleSide} depthWrite={false}/>
      </mesh>
      <mesh position={[0, 1.553, 0]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[.236, .015, 9, 36]}/><meshStandardMaterial color="#c8cfbf" metalness={.45}/></mesh>
      <group ref={soda} position={[0, .958, 0]}>
        <mesh position={[0, .252, 0]}><cylinderGeometry args={[.214, .174, .504, 26]}/><meshStandardMaterial color="#703117" roughness={.2}/></mesh>
      </group>
      <mesh ref={foam} position={[0, .97, 0]}><cylinderGeometry args={[.214, .21, .027, 26]}/><meshStandardMaterial color="#d69d5a"/></mesh>
      <group ref={bubbles}>
        {Array.from({ length: 9 }, (_, i) => <mesh key={i} position={[Math.sin(i * 2.4) * .15, 1, .12]}>
          <sphereGeometry args={[.009 + i % 3 * .003, 6, 5]}/><meshStandardMaterial color="#f0b570"/>
        </mesh>)}
      </group>
      {[0, 1, 2].map(i => <mesh key={i} position={[i * .06 - .06, 1.07 + .09 * i, .02]} rotation={[.31 * i, .42 * i, .28]}>
        <boxGeometry args={[.13, .13, .13]}/><meshStandardMaterial color="#c3ecdf" opacity={.65} transparent roughness={.14}/>
      </mesh>)}
      <mesh ref={stream} position={[0, 1.67, 0]}><cylinderGeometry args={[.023, .017, 1, 10]}/><meshStandardMaterial color="#a65322" roughness={.17}/></mesh>
      <group ref={bottle}>
        <mesh position={[0, -.20, 0]}><cylinderGeometry args={[.12, .12, .39, 20]}/><meshStandardMaterial color="#512c1b" roughness={.19}/></mesh>
        <mesh position={[0, .036, 0]}><cylinderGeometry args={[.042, .12, .10, 20]}/><meshStandardMaterial color="#512c1b" roughness={.19}/></mesh>
        <mesh position={[0, .14, 0]}><cylinderGeometry args={[.04, .04, .12, 18]}/><meshStandardMaterial color="#683d27" roughness={.19}/></mesh>
      </group>
    </group>
    <group position={[6.02, .92, .93]}>
      <mesh><cylinderGeometry args={[.39, .37, .056, 30]}/><meshStandardMaterial color="#eee2c6"/></mesh>
      <mesh position={[0, .153, 0]}><cylinderGeometry args={[.26, .29, .26, 24, 1, false, SLICE, TAU - SLICE]}/><meshStandardMaterial color="#3a1d16"/></mesh>
      <group ref={cakeTop}>
        <mesh position={[0, .153, 0]}><cylinderGeometry args={[.26, .29, .26, 8, 1, false, 0, SLICE]}/><meshStandardMaterial color="#4a2318"/></mesh>
      </group>
      <mesh ref={chocolate} position={[.06, .06, .16]}><sphereGeometry args={[.185, 20, 12]}/><meshStandardMaterial color="#572813" roughness={.18}/></mesh>
    </group>
    <group ref={spoon}>
      <mesh scale={[1, .22, 1.4]}><sphereGeometry args={[.085, 18, 10]}/><meshStandardMaterial color="#e8ded0" metalness={.75} roughness={.24}/></mesh>
      <Block at={[0, 0, .28]} size={[.035, .028, .48]} color="#beb8ab"/>
    </group>
  </>
}

export default function KitchenScene({ progress }: { progress: MotionValue<number> }) {
  return <Canvas frameloop="demand" shadows dpr={[1, 1.5]} camera={{ fov: 43, near: .1, far: 28 }}
    gl={{ antialias: true, alpha: false, powerPreference: 'low-power' }}>
    <Kitchen progress={progress}/>
  </Canvas>
}
