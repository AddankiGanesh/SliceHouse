import { Canvas, useFrame, useLoader, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import { useMotionValueEvent } from 'motion/react'
import type { MotionValue } from 'motion/react'
import { CatmullRomCurve3, TubeGeometry, Color, DoubleSide, ExtrudeGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, Path, PlaneGeometry, ShaderMaterial, Shape, ShapeGeometry, SphereGeometry, SRGBColorSpace, Texture, TextureLoader, TorusGeometry, Vector3 } from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { asset } from './menu'

const TAU = Math.PI * 2
const SLICE = TAU / 8
const scrollStep = (value: number, from: number, to: number) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)))
  return t * t * (3 - 2 * t)
}
const golden = new Color('#d88334')
const bakedCrustColor = new Color('#dbab73')
const raw = new Color('#ffe0ab')
const ovenTint = new Color('#eec092')
const daylight = new Color('#ffffff')
const UP = new Vector3(0, 1, 0)
const steamVertex = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`
const steamFragment = `
  varying vec2 vUv;
  uniform float phase;
  uniform float density;
  void main() {
    float height = vUv.y;
    float center = .5 + .15 * sin(height * 6.8 + phase)
      + .055 * sin(height * 18.0 - phase * 1.6);
    float width = mix(.055, .23, height);
    float body = 1.0 - smoothstep(width * .12, width, abs(vUv.x - center));
    float edges = smoothstep(.02, .26, height) * (1.0 - smoothstep(.45, .98, height));
    float billow = .62 + .38 * sin(height * 16.0 - phase);
    gl_FragColor = vec4(.98, .94, .88, density * body * edges * billow);
  }
`
const flameFragment = `
  varying vec2 vUv;
  uniform float phase;
  uniform float density;
  void main() {
    float h = vUv.y;
    float center = .5 + .12 * h * sin(phase + h * 8.0) + .08 * h;
    float taper = .38 * pow(1.0 - h, .85) + .018;
    float edge = 1.0 - smoothstep(taper * .2, taper, abs(vUv.x - center));
    float alpha = edge * smoothstep(0.0, .1, h) * (1.0 - smoothstep(.58, 1.0, h));
    vec3 color = mix(vec3(1.0, .78, .35), vec3(.96, .18, .025), smoothstep(.05, .83, h));
    gl_FragColor = vec4(color, density * alpha);
  }
`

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

function makeCutFace() {
  const profile = new Shape()
  profile.moveTo(0, -.058)
  profile.bezierCurveTo(.22, -.072, .64, -.063, .86, -.065)
  profile.bezierCurveTo(1.08, -.076, 1.08, .18, .96, .165)
  profile.bezierCurveTo(.79, .142, .86, .066, .72, .076)
  profile.bezierCurveTo(.49, .093, .25, .065, 0, .081)
  profile.closePath()
  const geometry = new ShapeGeometry(profile, 20)
  const uv = geometry.getAttribute('uv')
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * .86, .52 + uv.getY(i) * 3)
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
  const sliceCut = useRef<Group>(null)
  const dough = useRef<MeshStandardMaterial>(null)
  const crust = useRef<MeshStandardMaterial>(null)
  const bakedSurface = useRef<MeshBasicMaterial>(null)
  const bakedSlice = useRef<MeshBasicMaterial>(null)
  const bakedPhoto = useLoader(FoodTextureLoader, asset('garden'))
  const room = useRef<Group>(null)
  const ball = useRef<Mesh>(null)
  const doughBall = useMemo(() => {
    const geometry = new SphereGeometry(1, 48, 32)
    const vertices = geometry.getAttribute('position')
    for (let i = 0; i < vertices.count; i++) {
      const x = vertices.getX(i), y = vertices.getY(i), z = vertices.getZ(i)
      const unevenness = 1 + .024 * Math.sin(x * 8 + y * 6) * Math.cos(z * 7)
      vertices.setXYZ(i, x * unevenness, y * unevenness, z * unevenness)
    }
    geometry.computeVertexNormals()
    return geometry
  }, [])
  const mozzarellaGeometry = useMemo(() => new RoundedBoxGeometry(1, 1, 1, 2, .16), [])
  const swirlMesh = useRef<Mesh>(null)
  const sauceMaterial = useRef<MeshStandardMaterial>(null)
  const spiral = useMemo(() => new TubeGeometry(new CatmullRomCurve3(
    Array.from({ length: 161 }, (_, i) => {
      const t = i / 160
      return new Vector3(Math.cos(t * TAU * 5) * t * .81, .111, Math.sin(t * TAU * 5) * t * .81)
    })
  ), 200, .075, 8, false), [])
  const garnish = useLoader(FoodTextureLoader, ['mushroom','olives','pepper','basil'].map(name => asset('topping-pieces/' + name + '-roasted')))
  const saucePhoto = useLoader(FoodTextureLoader, asset('sauced-pizza'))
  const tomato = useMemo(() => {
    const map = saucePhoto.clone()
    map.repeat.set(.78, .78)
    map.offset.set(.11, .11)
    map.needsUpdate = true
    return map
  }, [saucePhoto])
  const flour = useMemo(() => {
    const data = new Float32Array(2400 * 3)
    for (let i = 0; i < data.length; i += 3) {
      const a = i * 2.39996
      const r = .32 + .88 * (.5 + .5 * Math.sin(i * 43.1)) ** 1.4
      data[i] = Math.sin(a) * r
      data[i + 1] = .927
      data[i + 2] = Math.cos(a) * r
    }
    return data
  }, [])
  const sauce = useRef<Group>(null)
  const toppingMeshes = useRef<(Mesh | null)[]>([])
  const peel = useRef<Group>(null)
  const ovenLight = useRef<import('three').PointLight>(null)
  const steam = useRef<Group>(null)
  const steamUniforms = useMemo(() => Array.from({ length: 5 }, () => ({
    phase: { value: 0 }, density: { value: 0 },
  })), [])
  const flames = useRef<Group>(null)
  const flameUniforms = useMemo(() => Array.from({ length: 9 }, () => ({
    phase: { value: 0 }, density: { value: 0 },
  })), [])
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
  const cutFace = useMemo(() => makeCutFace(), [])
  useEffect(() => () => {
    materialMaps.forEach(map => map.dispose())
    ovenGeometry.dispose()
    wholeCrust.dispose()
    sliceCrust.dispose()
    cutFace.dispose()
    spiral.dispose()
    tomato.dispose()
    doughBall.dispose()
    mozzarellaGeometry.dispose()
  }, [materialMaps, ovenGeometry, wholeCrust, sliceCrust, cutFace, spiral, tomato, doughBall, mozzarellaGeometry])
  const point = useMemo(() => new Vector3(), [])
  const basePoint = useMemo(() => new Vector3(), [])
  const direction = useMemo(() => new Vector3(), [])
  const cut = useRef<Group>(null)
  const strands = useRef<Group>(null)
  const lastPull = useRef(-1)
  const soda = useRef<Group>(null)
  const bubbles = useRef<Group>(null)
  const bottle = useRef<Group>(null)
  const stream = useRef<Mesh>(null)
  const foam = useRef<Mesh>(null)
  const cakeTop = useRef<Group>(null)
  const chocolate = useRef<Mesh>(null)
  const spoon = useRef<Group>(null)
  const invalidate = useThree(state => state.invalidate)
  const canvas = useThree(state => state.gl.domElement)
  useMotionValueEvent(progress, 'change', invalidate)
  useEffect(() => {
    let timer: number | undefined
    const observer = new IntersectionObserver(([entry]) => {
      window.clearInterval(timer)
      if (entry.isIntersecting) {
        timer = window.setInterval(() => {
          if (progress.get() > .655 && !document.hidden) invalidate()
        }, 50)
      }
    })
    observer.observe(canvas)
    return () => {
      observer.disconnect()
      window.clearInterval(timer)
    }
  }, [canvas, invalidate, progress])

  const shadowProgress = useRef(-1)
  useFrame(({ camera, size, clock, gl }) => {
    const p = Math.min(1, Math.max(0, progress.get()))
    if (p !== shadowProgress.current) {
      gl.shadowMap.needsUpdate = true
      shadowProgress.current = p
    }
    const reveal = scrollStep(p, .342, .421)
    if (room.current) {
      room.current.visible = reveal > 0
      room.current.position.y = -5 * (1 - reveal)
    }
    const knead = scrollStep(p, .008, .102)
    const toOven = scrollStep(p, .38, .505)
    const intoOven = scrollStep(p, .43, .55)
    const bake = scrollStep(p, .53, .64)
    const outOfOven = scrollStep(p, .62, .71)
    const toTable = scrollStep(p, .69, .803)
    const heat = scrollStep(p, .38, .51) * (1 - scrollStep(p, .645, .72))
    const pull = scrollStep(p, .82, .985)
    const pour = scrollStep(p, .748, .836)
    const dessert = scrollStep(p, .828, .914)
    const x = -4.5 + 4.5 * toOven + 4.65 * toTable
    const z = .67 - 1.98 * intoOven + 1.98 * outOfOven
    const settle = Math.sin(Math.PI * scrollStep(p, .724, .805))
    const y = 1.02 + .235 * scrollStep(p, .335, .39) - .18 * scrollStep(p, .73, .803) + .065 * settle
    if (ball.current) {
      const press = Math.sin(knead * Math.PI) * .05
      const height = .36 * (1 - knead) + .075 - press
      ball.current.scale.set(.49 + .47 * knead + press, height, .45 + .51 * knead)
      ball.current.position.y = .938 + height
      ball.current.rotation.y = -.32 + .53 * knead
      ball.current.visible = knead < .91
    }
    pizza.current?.position.set(x, y, z)
    if (pizza.current) pizza.current.visible = knead > .54
    pizza.current?.scale.set(.36 + .64 * knead, 1, .35 + .65 * knead)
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
    if (bakedSurface.current) bakedSurface.current.opacity = bake
    if (bakedSlice.current) bakedSlice.current.opacity = bake

    const swirl = scrollStep(p, .105, .177)
    const spread = scrollStep(p, .134, .194)
    if (swirlMesh.current) {
      swirlMesh.current.visible = swirl > 0 && spread < 1
      const material = swirlMesh.current.material as MeshStandardMaterial
      material.opacity = 1 - spread ** 2
    }
    spiral.setDrawRange(0, Math.floor(swirl * 200) * 48)
    if (sauceMaterial.current) sauceMaterial.current.opacity = spread * (1 - bake)
    if (sauce.current) {
      sauce.current.visible = bake < 1 && spread > 0
      const radius = .18 + .82 * spread
      sauce.current.scale.set(radius, 1, radius)
    }

    for (const [i, item] of toppings.entries()) {
      const piece = toppingMeshes.current[i]
      if (!piece) continue
      const start = (item.cheese ? .18 : .26) + item.delay * .74
      const time = Math.min(1, Math.max(0, (p - start) / .052))
      const fall = Math.min(1, time / .83) ** 2
      const rebound = Math.sin(Math.PI * scrollStep(time, .83, 1)) * .028
      piece.visible = fall > 0 && bake < 1
      piece.position.y = (item.cheese ? .172 : .199) + 1.06 * (1 - fall) + rebound
      piece.rotation.z = item.angle + (1 - fall) * Math.sin(i) * 1.8
      if (item.cheese) {
        const width = .088 + .027 * Math.sin(i * 4)
        piece.rotation.set(.12 * Math.sin(i) + (1 - fall) * 2.1, item.angle, .16 * Math.cos(i))
        piece.scale.set(width * (1 + .5 * bake), .069 * (1 - bake) + .003, width * (.82 + .23 * Math.cos(i) + bake * .5))
      } else {
        piece.scale.setScalar((.63 + .37 * fall) * (1 - bake))
      }
    }

    if (peel.current) {
      peel.current.visible = p > .31 && p < .84
      peel.current.position.set(x, y - .12, z + (1 - scrollStep(p, .31, .36)) * 3.8 + scrollStep(p, .78, .84) * 4.0)
    }
    if (sliceCut.current) sliceCut.current.visible = pull > .002
    if (cut.current) cut.current.visible = pull > .002
    slice.current?.position.set(.17 * pull, .72 * pull, .37 * pull)
    slice.current?.rotation.set(-.22 * pull, -.12 * pull, .20 * pull)
    if (strands.current && slice.current && pull !== lastPull.current) {
      lastPull.current = pull
      slice.current.updateMatrix()
      strands.current.visible = pull > .005
      for (const [i, strand] of strands.current.children.entries()) {
        // Anchor alternate strands along each cut and follow the rotating slice.
        const angle = i % 2 ? SLICE : 0
        const r = .055 + i * .063
        const tip = point.set(Math.sin(angle) * r, .104, Math.cos(angle) * r).applyMatrix4(slice.current.matrix)
        const edge = angle + (i % 2 ? 1 : -1) * (.09 + .14 * Math.sin(i * 5) ** 2)
        const anchor = r * (.88 + .15 * Math.cos(i * 4))
        const base = basePoint.set(Math.sin(edge) * anchor, .164, Math.cos(edge) * anchor)
        const snap = i % 4 === 0 ? 0 : scrollStep(pull, .47 + .037 * i, .58 + .037 * i)
        if (i % 2) base.lerp(tip, .88 * snap)
        else tip.lerp(base, .88 * snap)
        const length = direction.copy(tip).sub(base).length()
        strand.position.copy(base).lerp(tip, .5)
        strand.quaternion.setFromUnitVectors(UP, direction.normalize())
        const width = (1.12 + .43 * Math.sin(i * 19)) / Math.sqrt(1 + 7 * pull)
        strand.scale.set(width, length, width)
        // Viscous cheese narrows in the middle and gathers at both ends.
        const geometry = (strand as Mesh).geometry
        const vertices = geometry.getAttribute('position')
        for (let row = 0; row <= 16; row++) {
          const t = row / 16
          const tipBulge = .045 * (1 - t) ** 6 * (1 - (i % 2 ? 0 : snap))
          const baseBulge = .055 * t ** 6 * (1 - (i % 2 ? snap : 0))
          const taper = (.008 + tipBulge + baseBulge) * (1 + .17 * Math.cos(i + t * 11))
          const bend = pull * Math.sin(t * Math.PI) * (.065 * Math.sin(i * 4.8) + .025 * t)
          for (let side = 0; side <= 8; side++) {
            const theta = side * TAU / 8
            vertices.setXYZ(row * 9 + side, bend + taper * Math.sin(theta), .5 - t,
              taper * Math.cos(theta) + Math.sin(t * Math.PI) * .04 * Math.cos(i * 3) * pull)
          }
        }
        vertices.needsUpdate = true
        geometry.computeVertexNormals()
      }
    }

    const liquidHeight = .97 + .47 * pour
    soda.current?.scale.set(1, .08 + .92 * pour, 1)
    if (foam.current) {
      foam.current.visible = pour > .015
      foam.current.position.y = liquidHeight
    }
    if (bottle.current) {
      const tilt = scrollStep(p, .71, .748)
      const upright = scrollStep(p, .832, .876)
      bottle.current.position.set(.20 + .31 * (1 - tilt) + .23 * upright, 2.08 + .30 * (1 - tilt) + .78 * upright, .014)
      bottle.current.rotation.z = .86 + tilt * .49 - 1.65 * upright
      bottle.current.visible = tilt > .04 && upright < 1
    }
    if (stream.current) {
      stream.current.visible = p > .748 && p < .836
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
    spoon.current?.position.set(6.61, 1.76 - dessert * .54, 1.56 - dessert * .50)
    spoon.current?.rotation.set(.23 + dessert * .27, 0, -.21)
    const travel = scrollStep(p, .28, .48)
    const dining = scrollStep(p, .68, .84)
    const ingredients = scrollStep(p, .075, .19) * (1 - travel)
    const closeUp = scrollStep(p, .805, .98)
    const portrait = size.width <= size.height
    const aspect = size.width / size.height
    const distance = portrait ? Math.max(6.45, 3.92 / aspect) : Math.max(4.15, 6.12 / aspect)
    const elevation = .64 + .16 * knead + .18 * ingredients - .54 * travel + .39 * dining - .22 * closeUp
    const orbit = -.24 * Math.sin(p * TAU * 1.2) + .48 * dining - 1.02 * closeUp
    const radius = distance * (1 - (portrait ? .13 : .27) * closeUp - .11 * heat - .09 * ingredients)
    const focusY = 1.07 + .38 * closeUp
    camera.position.set(x + Math.sin(orbit) * radius * Math.cos(elevation),
      focusY + radius * Math.sin(elevation), z + Math.cos(orbit) * radius * Math.cos(elevation))
    camera.lookAt(x + .17 * dining, focusY, z + .12 * closeUp)
    if ('isPerspectiveCamera' in camera) {
      camera.projectionMatrix.elements[8] = portrait ? 0 : -.39 + .075 * travel
      camera.projectionMatrix.elements[9] = portrait ? .105 : -.04
    }
    if (bakedSurface.current) bakedSurface.current.color.copy(daylight).lerp(ovenTint, heat)
    if (bakedSlice.current) bakedSlice.current.color.copy(daylight).lerp(ovenTint, heat)
    if (ovenLight.current) ovenLight.current.intensity = .8 + heat * (9 + 1.7 * Math.sin(p * 132))
    if (flames.current) flames.current.children.forEach((flame, i) => {
      flame.scale.set(.22 + .037 * Math.sin(i), .5 + .31 * heat + .18 * Math.sin(p * 135 + i * 2.4), 1)
      flame.rotation.z = .12 * Math.sin(p * 157 + i * 3)
      const uniforms = (flame as Mesh<PlaneGeometry, ShaderMaterial>).material.uniforms
      uniforms.phase.value = p * 105 + i * 2.4
      uniforms.density.value = .36 + .53 * heat
    })
    if (steam.current) {
      const heatOffPizza = scrollStep(p, .655, .72)
      steam.current.visible = heatOffPizza > 0
      steam.current.position.set(x + .08 * pull, y + .15, z + .22 * pull)
      const time = clock.elapsedTime
      steam.current.children.forEach((wisp, i) => {
        const rise = (time / (2.6 + .17 * i) + i / steamUniforms.length) % 1
        wisp.position.set(-.44 + i * .21 + .16 * rise * Math.sin(i * 2.4), .21 + rise * .84, .06 + Math.cos(i * 2.4) * .31)
        wisp.scale.set(.27 + rise * .42, .47 + rise * .52, 1)
        wisp.quaternion.copy(camera.quaternion)
        const uniforms = (wisp as Mesh<PlaneGeometry, ShaderMaterial>).material.uniforms
        uniforms.phase.value = time * 2 + i * 3.4
        uniforms.density.value = (.15 + .18 * pull) * heatOffPizza * Math.sin(rise * Math.PI) ** 1.5
      })
    }
  })

  function cutFaces() {
    return [0, SLICE].map(angle => <group key={angle} rotation={[0, angle, 0]}>
      <mesh geometry={cutFace} rotation={[0, -Math.PI / 2, 0]}>
        <meshStandardMaterial map={materialMaps[0]} color="#edbc86" side={DoubleSide} roughness={.85}/>
      </mesh>
    </group>)
  }

  function pizzaToppings(raised: boolean) {
    return toppings.map(({ angle, r, slice, cheese }, i) => {
      if (slice !== raised) return null
      return <mesh key={i} castShadow ref={mesh => { toppingMeshes.current[i] = mesh }} position={[Math.sin(angle) * r, .165, Math.cos(angle) * r]}
        rotation={[cheese ? 0 : -Math.PI / 2, 0, angle]}>
        {cheese ? <><primitive object={mozzarellaGeometry} attach="geometry"/>
          <meshStandardMaterial color={i % 4 === 1 ? '#f7e8c8' : '#fff8e5'} roughness={.62}/></> :
          <><planeGeometry args={[.29,.29]}/><meshStandardMaterial map={garnish[i % 4]} alphaTest={.42} side={DoubleSide}/></>}
      </mesh>
    })
  }

  return <>

    <fog attach="fog" args={['#1b1510', 6, 19]}/>
    <ambientLight intensity={.72} color="#fff3dd"/>
    <directionalLight position={[-2, 6, 4]} intensity={2.5} color="#ffecd5" castShadow
      shadow-mapSize={[1024, 1024]} shadow-camera-left={-8} shadow-camera-right={8}
      shadow-camera-top={5} shadow-camera-bottom={-5} shadow-normalBias={.035}/>
    <pointLight ref={ovenLight} color="#ff651d" position={[0, 1.54, -2.21]} intensity={7} distance={3.5}/>
    <group ref={room}>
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
      {flameUniforms.map((uniforms, i) => <mesh key={i} position={[-.83 + i * .20, 1.51, -2.65 + .12 * Math.sin(i * 5)]}>
        <planeGeometry args={[1, 1]}/>
        <shaderMaterial vertexShader={steamVertex} fragmentShader={flameFragment} uniforms={uniforms} transparent depthWrite={false}/>
      </mesh>)}
    </group>
    </group>
    <mesh position={[-4.5,.892,.67]} receiveShadow>
      <cylinderGeometry args={[1.33,1.31,.066,96]}/>
      <meshStandardMaterial map={materialMaps[1]} color="#89674f"/>
    </mesh>
    <points position={[-4.5,0,.67]}>
      <bufferGeometry><bufferAttribute attach="attributes-position" args={[flour,3]}/></bufferGeometry>
      <pointsMaterial color="#fff6d9" transparent opacity={.45} size={.009}/>
    </points>
    <mesh ref={ball} geometry={doughBall} position={[-4.5,1.2,.67]} castShadow>
      <meshStandardMaterial map={materialMaps[0]} color="#fff9e6" roughness={.94}/>
    </mesh>
    <group ref={peel}>
      <mesh><cylinderGeometry args={[1.10, 1.10, .045, 36]}/><meshStandardMaterial color="#bec3c2" metalness={.62} roughness={.32}/></mesh>
      <Block at={[0, 0, 1.49]} size={[.17, .09, 1.55]} color="#977144" map={materialMaps[1]}/>
    </group>
    <group ref={steam}>
      {steamUniforms.map((uniforms, i) => <mesh key={i}>
        <planeGeometry args={[1, 1]}/>
        <shaderMaterial vertexShader={steamVertex} fragmentShader={steamFragment} uniforms={uniforms} transparent depthWrite={false}/>
      </mesh>)}
    </group>
    <group ref={pizza}>
      <mesh castShadow><cylinderGeometry args={[1.02, .99, .19, 56, 1, false, SLICE, TAU - SLICE]}/><meshStandardMaterial ref={dough} map={materialMaps[0]} color="#f4c88d"/></mesh>
      <mesh geometry={wholeCrust} rotation={[-Math.PI / 2, 0, SLICE - Math.PI / 2]} position={[0, .08, 0]} castShadow>
        <meshStandardMaterial ref={crustMaterial} map={materialMaps[3]} color="#f4c88d" roughness={.88}/>
      </mesh>
      <mesh ref={swirlMesh} geometry={spiral} scale={[1,.13,1]} position={[0,.13,0]}>
        <meshStandardMaterial color="#a82614" roughness={.52} transparent depthWrite={false}/>
      </mesh>
      <group ref={sauce}>
        <mesh position={[0,.139,0]} rotation={[-Math.PI / 2,0,0]}>
          <circleGeometry args={[.90,80]}/><meshStandardMaterial ref={sauceMaterial} map={tomato} roughness={.57} transparent depthWrite={false}/>
        </mesh>
      </group>
      <group ref={cut}>{cutFaces()}</group>
      {pizzaToppings(false)}
      <mesh position={[0, .173, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[1.08, 64, SLICE - Math.PI / 2, TAU - SLICE]}/>
        <meshBasicMaterial ref={bakedSurface} map={bakedPhoto} transparent opacity={0} depthWrite={false} toneMapped={false}/>
      </mesh>
      <group ref={slice}>
        <mesh geometry={sliceCrust} rotation={[-Math.PI / 2, 0, -Math.PI / 2]} position={[0, .08, 0]} castShadow>
          <meshStandardMaterial ref={sliceCrustMaterial} map={materialMaps[3]} color="#f4c88d" roughness={.88}/>
        </mesh>
        <mesh castShadow><cylinderGeometry args={[1.02, .99, .19, 12, 1, false, 0, SLICE]}/><meshStandardMaterial ref={crust} map={materialMaps[0]} color="#f4c88d"/></mesh>
        <group ref={sliceCut}>{cutFaces()}</group>
        {pizzaToppings(true)}
        <mesh position={[0, .173, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[1.08, 16, -Math.PI / 2, SLICE]}/>
          <meshBasicMaterial ref={bakedSlice} map={bakedPhoto} transparent opacity={0} depthWrite={false} toneMapped={false}/>
        </mesh>
      </group>
      <group ref={strands}>
        {Array.from({ length: 13 }, (_, i) => <mesh key={i}>
          <cylinderGeometry args={[.02, .02, 1, 8, 16, true]}/>
          <meshPhysicalMaterial color={i % 3 ? '#fff1c6' : '#f4d592'} roughness={.29} clearcoat={.28}/>
        </mesh>)}
      </group>
    </group>
    <group position={[4.65, .938, .67]}>
      <mesh receiveShadow><cylinderGeometry args={[1.13, 1.17, .058, 48]}/><meshStandardMaterial map={materialMaps[1]} color="#c49c71" roughness={.85}/></mesh>
      <Block at={[-1.35, 0, 0]} size={[.7, .058, .37]} color="#c49c71" map={materialMaps[1]}/>
    </group>
    <group position={[6.82, 0, -.12]}>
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
    <group position={[6.45, .92, 1.25]}>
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
  return <Canvas frameloop="demand" shadows={{ autoUpdate: false }} dpr={[1, 1.5]} camera={{ fov: 43, near: .1, far: 28 }}
    gl={{ antialias: true, alpha: true, powerPreference: 'low-power' }}>
    <Kitchen progress={progress}/>
  </Canvas>
}
