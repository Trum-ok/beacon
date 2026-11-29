// Финал (рассвет): на событие `dawn` камера вылетает из фонарной комнаты, проходит над светлеющим
// заливом, разворачивается и садится на пейзаж — маяк на мысу, гавань с лодками у причала, за башней
// встаёт солнце. Дальше камера едва заметно плывёт, пока на экране итог. Ведёт пролёт `Timeline` со
// свободным значением 0…1 на часах игры (`clock: "game"`) — на всех хостах и в headless кадр в кадр.
// Солнце рассвета даёт длинные тёплые тени (`SUNLIGHT`): на старте пролёта солнце сцены пересоздаётся с
// тенями (`relight`), «Ещё ночь» возвращает луну без них. Сел на пейзаж — событие `landscape` (итог
// `ui/dawn.ts` проявляет журнал). «Ещё ночь» (`night`) — камера обратно на план `CAMERA`, берег и солнце убраны.
import { bus, evt } from "../core/events"
import { phase } from "../core/state"
import { fly, shore, type Key, type Shore, type V3 } from "./shore"
import { ATMOS, CAMERA, MOON_DIR, RENDER, hex, relight, setFov } from "./world"

/** Пролёт до пейзажа, мс. */
const DURATION = 8200

/** После посадки камера ещё медленно плывёт к `DRIFT` за столько мс — пейзаж живой, не стоп-кадр. */
const DRIFT_MS = 40000

/** Ключи пролёта: из фонарной комнаты над заливом, разворот за гаванью, пейзаж с воды. Пейзаж — с
 *  моря за гаванью, почти на линии «гавань → маяк»: гавань с лодками у причала и маяк за ней — в
 *  правой половине кадра (x > 450 из 844), левая — море и небо под итогом `ui/dawn.ts`. Первый ключ —
 *  план ночи `CAMERA`. */
const PATH: Key[] = [
  { at: CAMERA.at, look: CAMERA.lookAt, fov: CAMERA.fov }, // в фонарной комнате — план ночи
  { at: [0, 20, -12], look: [0, 3, -48], fov: 58 }, // вылет над поручнем, залив под нами
  { at: [-10, 15, -40], look: [6, 3, -40], fov: 52 }, // над гаванью, лодки у причала
  { at: [-8, 8, -60], look: [14, 6, -26], fov: 48 }, // разворот за гаванью к маяку
  { at: [2, 5, -54], look: [21.1, 6, -21.6], fov: 46 }, // пейзаж: гавань и маяк справа, солнце рядом
]

/** Куда камера доплывает за `DRIFT_MS` после посадки: чуть ближе к гавани, кадр тот же. */
const DRIFT: Key = { at: [2.5, 5.2, -53.3], look: [21.3, 6.2, -21], fov: 45.5 }

/** Солнце над горизонтом за башней: диск и ореол (плоскость к камере пейзажа). Дальше `FOG.cutoff`. */
const SUN = { at: [240, 66, 1011] as V3, size: 34, glow: 520, disc: "#fff6e4" }

/** Солнце рассвета: низкое (~12°, тени ≈4,7 высоты предмета) и справа-спереди камеры пейзажа — тени домиков,
 *  деревьев, маяка и свай тянутся по траве и причалу влево и к зрителю, через кадр. Против света (с диска `SUN`) лица
 *  предметов к камере сами в тени и длинные тени не читаются — проверено. Тени — только у него:
 *  `quality` 1 — PCF, ~3 % кадра (2 — VSM: кладёт в карту каждого приёмника, с куполом неба и водой — дороже).
 *  `distance` — от камеры пейзажа хватает до маяка и домиков за ним. Направление ведётся от лунного к `dir`
 *  за первую часть пролёта (`turn`) — тени разворачиваются, а не прыгают. */
const SUNLIGHT = { dir: [0.547, -0.208, -0.811] as V3, quality: 1 as const, distance: 90, turn: 0.6 }

/** Цвета берега на рассвете: трава острова — зелень пака (камень обрыва — `shore.ts`), подложка воды — вода рассвета. */
const DAWN_SHORE = { headland: "#5f7a4a", sea: hex(ATMOS.dawn.water) }

/** Ход по времени: мягкий разгон, долгое торможение у пейзажа. */
const ease = (k: number): number => (k < 0.25 ? (k * k) / 0.5 : 1 - (Math.pow(1 - k, 2) * 0.75) / 0.5625)

/** Ореол солнца: радиальный градиент, тёплое ядро гаснет к краю. */
const sunGlow = (): Texture => {
  const N = 64
  const px = new Uint8Array(N * N * 4)
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const r = Math.min(1, Math.hypot((i + 0.5) / N - 0.5, (j + 0.5) / N - 0.5) * 2)
      const k = (j * N + i) * 4
      px[k] = 255
      px[k + 1] = 214
      px[k + 2] = 160
      px[k + 3] = Math.round(255 * Math.pow(1 - r, 2.2) * 0.8)
    }
  return Texture.fromPixels(N, N, px)
}

/** Пролёт рассвета и пейзаж с маяком. Подключает `src/boot.ts` после `Intro`. */
export class Finale extends System<"finale"> {
  private tl: Animation | null = null
  private drift: Animation | null = null
  private shore!: Shore
  private sun!: Mesh
  private glow!: Mesh
  /** Солнце сейчас с тенями (рассвет). */
  private shadows = false

  protected onAttach(): void {
    this.shore = shore(this.scene)
    this.sun = Mesh.sphere({
      name: "finale-sun",
      radius: 1,
      scale: SUN.size,
      position: SUN.at,
      material: Material.unlit({ color: SUN.disc }),
      castShadows: false,
    })
    this.glow = Mesh.plane({
      name: "finale-sun-glow",
      normal: [0, 0, 1],
      material: Material.unlit({ color: "#ffffff", map: sunGlow(), transparent: true }),
      castShadows: false,
    })
    // ореол чуть ближе диска, лицом к камере пейзажа
    const end = PATH[PATH.length - 1].at
    const d = Math.hypot(SUN.at[0] - end[0], SUN.at[1] - end[1], SUN.at[2] - end[2])
    const back = (d - 40) / d
    this.glow.position = [0, 1, 2].map((i) => end[i] + (SUN.at[i] - end[i]) * back) as V3
    this.glow.lookAt(end, "z")
    this.glow.scale = [SUN.glow, SUN.glow, 1]
    this.scene.add(this.sun, this.glow)
    this.showSun(false)
    bus.on("dawn", () => this.start())
    bus.on("night", () => this.stop())
  }

  /** Солнце с тенями на рассвет / луна без теней на ночь. Динамическое разрешение на рассвете выключено:
   *  под нагрузкой движок, ужимая буферы, перестаёт рисовать тени (проверено на desktop) — а пролёт лёгкий. */
  private light(dawn: boolean): void {
    if (dawn === this.shadows) return
    this.shadows = dawn
    relight(this.scene, dawn ? SUNLIGHT : null)
    this.scene.setRenderOptions(RENDER.scale, !dawn && RENDER.dynamic)
  }

  private showSun(v: boolean): void {
    this.sun.visible = v
    this.glow.visible = v
  }

  private start(): void {
    this.cancel()
    this.light(true)
    this.shore.paint(DAWN_SHORE.headland, DAWN_SHORE.sea, true)
    this.shore.show(true)
    this.showSun(true)
    this.pose(0)
    this.tl = Timeline({ clock: "game" })
      .animate({ from: 0, to: 1, duration: DURATION, easing: "linear", onUpdate: (k: number) => this.pose(ease(k)) })
      .call(DURATION, () => this.land())
      .play()
    evt("finale", "fly", "ms=" + DURATION)
  }

  private pose(k: number): void {
    if (phase.value !== "dawn") return
    this.shore.follow(fly(this.scene.camera, PATH, k))
    const sun = Light.lastSun
    if (sun) {
      const t = Math.min(1, k / SUNLIGHT.turn)
      const s = t * t * (3 - 2 * t)
      sun.direction = [0, 1, 2].map((i) => MOON_DIR[i] + (SUNLIGHT.dir[i] - MOON_DIR[i]) * s) as V3
    }
  }

  /** Сели на пейзаж: итог проявляет журнал, камера дальше едва плывёт. */
  private land(): void {
    if (phase.value !== "dawn") return
    evt("finale", "land")
    bus.emit("landscape")
    const path = [PATH[PATH.length - 1], DRIFT]
    this.drift = Timeline({ clock: "game" })
      .animate({ from: 0, to: 1, duration: DRIFT_MS, easing: "linear", onUpdate: (k: number) => {
        if (phase.value === "dawn") fly(this.scene.camera, path, k * k * (3 - 2 * k))
      } })
      .play()
  }

  private cancel(): void {
    this.tl?.cancel()
    this.drift?.cancel()
    this.tl = this.drift = null
  }

  /** Новая ночь: камера на план, берег и солнце убраны. */
  private stop(): void {
    if (!this.tl && !this.drift && !this.sun.visible) return
    this.cancel()
    this.light(false)
    this.shore.show(false)
    this.showSun(false)
    evt("finale", "off")
    const cam = this.scene.camera
    cam.position = CAMERA.at
    cam.lookAt(CAMERA.lookAt)
    setFov(cam, CAMERA.fov)
  }

  update(): void {}
}
