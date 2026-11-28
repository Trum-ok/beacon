// Берег снаружи маяка и пролёты камеры — общее для вступления (`intro.ts`) и финала (`finale.ts`).
// Ночью камера в фонарной комнате, и этих декораций нет: башня изнутри закрыла бы залив, мыс и
// подложка воды не нужны. Пролёт снаружи включает их (`shore(scene).show(true)`), а на каждом кадре
// пролёта `follow(at)` прячет башню и показывает раму фонарной комнаты, когда камера внутри.
import { LAMP } from "../core/controls"
import { ATMOS, hex, setFov, showLantern } from "./world"

export type V3 = [number, number, number]

/** Ключ пролёта: где камера, куда смотрит, вертикальный fov (под 844×390). */
export type Key = { at: V3; look: V3; fov: number }

/** Башня маяка снаружи (`lighthouse.glb`, 1.48×4.26×1.48 м): масштаб и основание; фонарная комната
 *  модели — вокруг `LAMP`. Изнутри её стены закрыли бы залив — ближе `hideWithin` она скрыта. */
const TOWER = { scale: 6, y: -5.2, hideWithin: 4 }

/** Ночью башня — одноцветный силуэт в лунном свете (красная крыша не выбивается из синей ночи); на
 *  рассвете — в своих цветах. */
const TOWER_LOOK = { night: "#4a5574", roughness: 0.85 }

/** Рама и стекло фонарной комнаты (`world.ts`) видны, только когда камера ближе — уже внутри башни. */
const LANTERN_WITHIN = 3

/** Подложка воды: сетка волны (`weather.ts`) — трапеция под план ночи (z < −2), а пролёт смотрит и
 *  вбок, и за маяк. Плоская, чуть ниже зыби, цвета тихой воды. */
const SEA = { at: [0, -0.15, -100] as V3, size: 1800 }

/** Мыс под маяком — камень, чтобы за башней была земля, а не пустота. */
const HEADLAND = { at: [0, -2, 10] as V3, scale: [26, 7, 22] as V3, color: "#2c3550" }

export type Shore = {
  /** Показать / спрятать берег (башню, мыс, подложку воды). */
  show(v: boolean): void
  /** Камера пролёта в `at`: башня скрыта изнутри, рама фонарной комнаты — только внутри. `inside` —
   *  решить «внутри» самому (вступление меняет башню на раму разом, под вспышкой), иначе — по расстоянию. */
  follow(at: V3, inside?: boolean): void
  /** Цвета берега (мыс, подложка воды) — ночь синяя, рассвет тёплый; `day` — башня в своих цветах. */
  paint(headland: string, sea: string, day?: boolean): void
}

let one: Shore | null = null

/** Берег сцены — один на всех (модель башни грузится раз). Создаётся скрытым. */
export const shore = (scene: Scene): Shore => {
  if (one) return one
  const headland = Mesh.sphere({
    name: "shore-headland",
    radius: 1,
    position: HEADLAND.at,
    scale: HEADLAND.scale,
    material: Material.lit({ color: HEADLAND.color, roughness: 1 }),
    castShadows: false,
  })
  const sea = Mesh.plane({
    name: "shore-sea",
    normal: [0, 1, 0],
    position: SEA.at,
    scale: [SEA.size, 1, SEA.size],
    material: Material.lit({ color: hex(ATMOS.calm.water), roughness: 0.38 }),
    castShadows: false,
  })
  scene.add(sea, headland)
  let on = false
  let towerOn = false
  // две башни: ночная — копия модели в одном приглушённом материале, дневная — в родных цветах GLB
  let tower: Model | null = null
  let nightTower: Model | null = null
  let day = false
  const apply = (): void => {
    headland.visible = on
    sea.visible = on
    if (tower) tower.visible = on && towerOn && day
    if (nightTower) nightTower.visible = on && towerOn && !day
  }
  void Model.load(asset("../../assets/models/lighthouse.glb")).then((m) => {
    const place = (t: Model, name: string): Model => {
      t.name = name
      t.position = [LAMP.x, TOWER.y, LAMP.z]
      t.scale = [TOWER.scale, TOWER.scale, TOWER.scale]
      scene.add(t)
      return t
    }
    nightTower = place(m.clone(), "shore-tower-night")
    const mat = Material.lit({ color: TOWER_LOOK.night, roughness: TOWER_LOOK.roughness })
    nightTower.traverse((n) => {
      if (n !== nightTower) n.setMaterial(mat)
    })
    tower = place(m, "shore-tower")
    apply()
  })
  apply()
  one = {
    show(v) {
      on = v
      apply()
      if (!v) showLantern(true)
    },
    follow(at, inside) {
      const d = Math.hypot(at[0] - LAMP.x, at[2] - LAMP.z)
      towerOn = inside === undefined ? d > TOWER.hideWithin : !inside
      apply()
      showLantern(inside === undefined ? d < LANTERN_WITHIN : inside)
    },
    paint(h, s, d = false) {
      headland.material.color = h
      sea.material.color = s
      day = d
      apply()
    },
  }
  return one
}

/** Catmull-Rom по четырём точкам, t ∈ 0…1 между p1 и p2. */
const cr = (p0: number, p1: number, p2: number, p3: number, t: number): number => {
  const t2 = t * t
  const t3 = t2 * t
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
}

/** Точка сплайна по ключам `pick(i)` при k ∈ 0…1 (концы — без перелёта). */
const along = (pick: (i: number) => V3, n: number, k: number): V3 => {
  const s = Math.max(0, Math.min(1, k)) * (n - 1)
  const i = Math.min(n - 2, Math.floor(s))
  const t = s - i
  const p = (j: number): V3 => pick(Math.max(0, Math.min(n - 1, j)))
  const a = p(i - 1), b = p(i), c = p(i + 1), d = p(i + 2)
  return [cr(a[0], b[0], c[0], d[0], t), cr(a[1], b[1], c[1], d[1], t), cr(a[2], b[2], c[2], d[2], t)]
}

/** Ставит камеру на пролёт `path` при k ∈ 0…1 (сплайн по ключам, fov — линейно между ключами).
 *  Возвращает, где камера. */
export const fly = (cam: Camera, path: readonly Key[], k: number): V3 => {
  const at = along((i) => path[i].at, path.length, k)
  cam.position = at
  cam.lookAt(along((i) => path[i].look, path.length, k))
  const s = Math.max(0, Math.min(1, k)) * (path.length - 1)
  const i = Math.min(path.length - 2, Math.floor(s))
  setFov(cam, path[i].fov + (path[i + 1].fov - path[i].fov) * (s - i))
  return at
}
