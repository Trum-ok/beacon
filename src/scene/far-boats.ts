// Дальние кораблики у горизонта (горизонт залива — `horizon.ts`, вступление — `intro.ts`): маленькие
// низкополигональные силуэты вместо огней — парусник (корпус, мачта, два треугольных паруса) и
// пароходик (корпус, рубка, труба). Грани плоские, без текстур и теней; корпус и паруса — два общих
// материала на все кораблики, цвет перекрашивает владелец (ночь, туман, рассвет, молния).
// Нос — по +X, ватерлиния — y = 0, длина корпуса — 1 (масштаб задаёт владелец).

type V3 = [number, number, number]

export type FarBoatKind = "sail" | "steam"

export type FarBoatMats = { hull: Material; sail: Material }

/** Цвета по умолчанию: тёмный корпус, паруса и рубка светлее — ловят луну. */
export const FAR_BOAT_LOOK = { hull: "#1c2440", sail: "#8f9ac0" }

export const farBoatMaterials = (): FarBoatMats => ({
  hull: Material.lit({ color: FAR_BOAT_LOOK.hull, roughness: 1 }),
  sail: Material.lit({ color: FAR_BOAT_LOOK.sail, roughness: 1, doubleSided: true }),
})

/** Плоские треугольники → геометрия с нормалью на грань (наружу от `c`, если задан). */
const facets = (tris: V3[][], c?: V3): Geometry => {
  const pos: number[] = []
  const nor: number[] = []
  const uv: number[] = []
  const idx: number[] = []
  for (const t of tris) {
    let [a, b, d] = t
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2]
    const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2]
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
    if (c) {
      const mx = (a[0] + b[0] + d[0]) / 3 - c[0], my = (a[1] + b[1] + d[1]) / 3 - c[1], mz = (a[2] + b[2] + d[2]) / 3 - c[2]
      if (nx * mx + ny * my + nz * mz < 0) {
        ;[b, d] = [d, b]
        nx = -nx
        ny = -ny
        nz = -nz
      }
    }
    const l = Math.hypot(nx, ny, nz) || 1
    for (const p of [a, b, d]) {
      idx.push(pos.length / 3)
      pos.push(p[0], p[1], p[2])
      nor.push(nx / l, ny / l, nz / l)
      uv.push(0, 0)
    }
  }
  return new Geometry(new Float32Array(pos), new Float32Array(nor), new Uint16Array(idx), new Float32Array(uv))
}

/** Корпус: палуба с острым приподнятым носом и транцем, днище уже палубы. `h` — высота борта. */
const hullGeometry = (h: number, w: number): Geometry => {
  const top: V3[] = [[-0.5, h, w / 2], [0.18, h, w / 2], [0.5, h * 1.35, 0], [0.18, h, -w / 2], [-0.5, h, -w / 2]]
  const bot: V3[] = [[-0.44, 0, w * 0.32], [0.14, 0, w * 0.32], [0.4, h * 0.15, 0], [0.14, 0, -w * 0.32], [-0.44, 0, -w * 0.32]]
  const tris: V3[][] = []
  const n = top.length
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    tris.push([top[i], top[j], bot[j]], [top[i], bot[j], bot[i]])
  }
  for (let i = 1; i < n - 1; i++) {
    tris.push([top[0], top[i], top[i + 1]], [bot[0], bot[i], bot[i + 1]])
  }
  return facets(tris, [0, h / 2, 0])
}

const geo: Partial<Record<string, Geometry>> = {}

/** Кораблик-силуэт: `Node` с корпусом и надстройкой; нос по +X, длина 1. */
export const farBoat = (name: string, kind: FarBoatKind, mats: FarBoatMats): Node => {
  const node = new Node()
  node.name = name
  if (kind === "sail") {
    const hull = (geo.sailHull ??= hullGeometry(0.11, 0.3))
    // грот за мачтой и кливер к носу — одна сетка из двух треугольников
    const sails = (geo.sails ??= facets([
      [[0.02, 0.17, 0], [0.02, 0.88, 0], [-0.4, 0.2, 0]],
      [[0.06, 0.2, 0], [0.06, 0.78, 0], [0.47, 0.17, 0]],
    ]))
    const mast = Mesh.cylinder({ name: name + "-mast", radius: 0.012, edges: 4, material: mats.hull, castShadows: false })
    mast.scale = [1, 0.82, 1]
    mast.position = [0.04, 0.5, 0]
    node.add(
      Mesh.from(hull, { name: name + "-hull", material: mats.hull, castShadows: false }),
      Mesh.from(sails, { name: name + "-sails", material: mats.sail, castShadows: false }),
      mast,
    )
  } else {
    const hull = (geo.steamHull ??= hullGeometry(0.13, 0.26))
    const cabin = Mesh.box({ name: name + "-cabin", position: [-0.12, 0.2, 0], scale: [0.34, 0.12, 0.17], material: mats.sail, castShadows: false })
    const bridge = Mesh.box({ name: name + "-bridge", position: [-0.04, 0.3, 0], scale: [0.14, 0.08, 0.15], material: mats.sail, castShadows: false })
    const funnel = Mesh.cylinder({ name: name + "-funnel", radius: 0.035, edges: 6, material: mats.hull, castShadows: false })
    funnel.scale = [1, 0.2, 1]
    funnel.position = [-0.22, 0.36, 0]
    node.add(Mesh.from(hull, { name: name + "-hull", material: mats.hull, castShadows: false }), cabin, bridge, funnel)
  }
  return node
}
