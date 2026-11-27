# Процедурный 3D-мир: тропа кусками, сид, биомы, время суток, камера, погода, качество

Читать, когда строится бесконечный / процедурный мир (писалось под прошлую игру проекта — тропу с привалом; примеры — оттуда). Всё API — из доков и
типов 2.14.3; помеченное «проверено» запускалось 2026-11-24 на `--sim` / `--desktop`.
Раскладка файлов — по `api/cookbook/project-architecture.md` (SKILL.md §3): каждая часть ниже —
отдельная система (`World`, `Biomes`, `Sky`, `Director`, `Weather`, `Quality`), числа — в `config.ts`.

## Стриминг кусков террейна (проверено: tsc + `lecodes test --sim` + `--desktop`; кусок 33×33 — 1–14 мс)

```ts
// src/world.ts — система: куски впереди создаются, сзади уничтожаются, туман прячет край
const CH = 32                                    // м, сторона куска (config.ts)
const SEED_X = 42 * 10007                        // сид мира как сдвиг координат шума
export class World extends System<'world', Scene> {
  private noise = new Noise()
  private chunks: Terrain[] = []
  private next = 0
  onAttach() { this.noise.frequency = 0.05; this.noise.octaves = 3; for (let i = 0; i < 3; i++) this.make() }
  private make() {
    const i = this.next++
    const x0 = -CH / 2, z0 = -(i + 1) * CH       // где встанет кусок (мир)
    const ter = Terrain.create({ size: CH + 1, cellSize: 1, chunk: CH, name: `chunk${i}`,
      heights: (x, z) => 2 * this.noise.get(SEED_X + x0 + x, z0 + z) })   // МИРОВЫЕ координаты → без швов
    ter.node.position = [x0, 0, z0]
    ter.node.aspect(Shape, { heightfield: true }).aspect(Physics, { motion: 'static' })   // после create/commit
    this.scene.add(ter.node)
    this.chunks.push(ter)
    console.log(`[evt] chunk +${i}`)
  }
  update() {
    const z = this.scene.camera.worldPosition.z
    if (-z > (this.next - 2) * CH) { this.make(); this.chunks.shift()!.node.destroy() }   // destroy() освобождает
  }
}
```
- Соседние куски делят край: `size = CH + 1` сэмплов, высоты из мировых координат.
- `Noise` детерминирован с фиксированным сидом (опции seed нет) → сид мира = сдвиг координат
  (`SEED_X = seed * 10007`). Прочая случайность — `Level.rng(seed)` (mulberry32): отдельный поток на
  кусок, `Level.rng(seed * 1000 + i)`, чтобы порядок генерации не менял мир.
- Высота под героем / предметом: `ter.worldHeightAt(x, z)` (NaN вне сетки — взять соседний кусок).
- Тропа-сплайн: готового сплайна в SDK нет (есть только `animate/bezier` для easing) — своя
  Catmull-Rom по контрольным точкам из `Level.rng`; террейн прижать к тропе через
  `ter.conformPath(…)` (`api/3d/terrain.md` → «Roads and foundations»), не проверено.
- Растительность на куске: одна `InstancedMesh` на вид × кусок (`setAt` … `commit()`, `rotation:
  Quat.fromEuler`), уничтожается вместе с узлом куска (сделать её ребёнком `ter.node`). Для GLB-растений —
  `Model.load(src, {foliage: true})` + `clone()` или `Scatter(model, placements, {cell})` (типы `gl/Scatter.d.ts`).
  В headless инстансы не рисуются и в `--map` не попадают — считать их логом.
- Туман: `fog: { color, density: 0.03–0.06, start: 4 }` при `CH = 32` и 3 кусках впереди прячет край
  (проверено). `camera.far` — чуть дальше последнего куска.

## Биомы: плавное смешение

- Каждый кадр можно (проверено, ~0.5 мс/кадр на M1): `scene.setFog({...})`, `sun.color`,
  `sun.intensity`, `scene.environmentIntensity`, `scene.skybox = '#…'` (цвет), `Foliage.wind({...})`,
  поля «живой полосы» постобработки (`bloom`, `vignette`, `ambientOcclusion`, `depthOfField`).
- Грейдинг (`contrast`, `saturation`, `lut`…) — НЕ каждый кадр: перепечка LUT (SKILL.md §4).
- Палитра биома = таблица в `config.ts` (`fog`, `sky`, `sun`, `grade`, `flora`); `Biomes` считает
  вес `k` по пройденной дистанции и лерпит числа/цвета (цвет — массив `[r,g,b]` 0–1).

## Небо и время суток

- `sun.direction`, `sun.intensity` (люкс, полдень ~100 000), `sun.color` — живые, тени — только при
  создании (SKILL.md §5, доки отстали).
- Небо: `skybox` — цвет (плоский) или `{ texture: asset('./sky.ktx') }` (KTX1-куб; `lecodes assets sky
  env.hdr` → `sky.ktx` + `ibl.ktx`, skill `lecodes-assets`). Процедурного неба / атмосферы в SDK нет:
  градиент — цвет skybox + туман (туман по умолчанию красит и небо, сглаживая горизонт).
- Ночь: экспозиция камеры, а не гашение ламп: `scene.camera.exposureCompensation` (+стопы темноте),
  `environmentIntensity` вниз, светлячки/костёр — `Particles` с `emissive` (пост-экспозиционный, не гаснет).

## Камера-режиссёр

- Камера едет за узлом-«ригом»: `scene.camera.follow(rig)` (поза копируется жёстко, вниз по −Z рига).
  Планы = разные риги (над плечом, сбоку, общий сверху); переход — `Timeline({ clock: 'game' })`
  `.add(rig, { position: [[…], […]], duration: 1500, easing: 'inOutCubic' }).play()` плюс `rig.lookAt`
  в системе каждый кадр (проверено на `--desktop`: проезд + `.call(ms, fn)` срабатывает).
- Мягкое преследование: `pos.lerp(goal, 1 - Math.pow(k, dt))` в `update` аспекта/системы с
  `static after = [Hero…]` (`guide/3d/camera.md`).
- Наезд/зум: `camera.animateTo({ fov: 35, duration: 800 })` (не в headless и не в Web Lite).
- Фокус: `scene.postProcessing.depthOfField = { focusDistance: d }` каждый кадр; `strength: 3–4` при fov 60.
- 3D-треки Timeline в headless не играют (но `call` срабатывает) — проверять кадрами на `--desktop`.

## Погода и огонь (частицы)

- Дождь/снег: эмиттер — ребёнок камеры, `shape: { type: 'box', min, max }` над ней, `space: 'world'`
  (капли не тащатся за камерой), дождь `render: 'stretch'`, снег — `noise`, `drag`. `maxParticles`
  по бюджету (точки до 65 536, квадов до 16 000). Смена интенсивности — живой `rate`.
- Искры костра: `blend: 'add'`, `emissive: 2`, вверх — `startVelocity: {dir: [0,1,0], speed: {min:1,max:3},
  spread: 0.4}` + малая `gravity` (ПОЛОЖИТЕЛЬНАЯ тянет вниз), `color: colorCurve('#ffcc44').to('#ff000000')`
  (проверено на `--desktop`). Дым — `blend: 'alpha'`, `depthFade` для мягкого стыка с землёй; `lit` —
  только при запечённом свете.
- Шлейф (шарф на ветру, светлячок) — `Trail` ребёнком узла; `emitting = false` — плавно гаснет (проверено).
- В тестах — `seed: N` для детерминизма; headless частицы симулирует, но не рисует.

## Привал: физика

- Ветка: `Mesh/Model` + `.aspect(Shape, {})` (авто по мешу) `.aspect(Physics)`; бросок —
  `physics.applyImpulseAt(v, worldPoint)` (центральный импульс не крутит).
- Костёр — `Shape` + `Trigger`; `'enter'` на ветке → `[evt] branch in fire`, вспышка `Light.point` +
  `sparks.spawn(40)`. Герой с `CharacterController` триггер НЕ задевает — привал по дистанции.
- Тап по ветке: `scene.addEventListener('click', ev => ev.target)` — узлу нужен `Shape`.

## Профили качества (телефон с экраном, включённым часами)

```ts
// src/quality.ts — применить на старте и при смене (не каждый кадр). Проверено: tsc + --desktop
// (лог «frame rate cap: 30 fps», солнце пересоздано «PCF, map 1024, … over 25 m»)
type Q = { scale: number; dyn: boolean; aa: boolean | 2 | 4 | 'taa'; shadows: 0 | 1 | 2 | 3; shadowDist: number
           ao: boolean; bloom: boolean; lodBias: number; fps: number }
export const QUALITY: Record<'low' | 'high', Q> = {
  low:  { scale: 0.6, dyn: true,  aa: false, shadows: 1, shadowDist: 25, ao: false, bloom: false, lodBias: 2, fps: 30 },
  high: { scale: 1,   dyn: false, aa: 'taa', shadows: 2, shadowDist: 40, ao: true,  bloom: true,  lodBias: 1, fps: 60 },
}
export const applyQuality = (scene: Scene, q: Q) => {
  scene.setRenderOptions(q.scale, q.dyn)
  scene.setAntialias(q.aa)
  scene.postProcessing.apply({ ambientOcclusion: q.ao, bloom: q.bloom })
  scene.setLodBias(q.lodBias)
  device.setFrameRate(q.fps)                 // SKILL.md §4
  const old = Light.lastSun                   // параметры тени — только при создании солнца
  if (old && old.shadowsQuality !== q.shadows) {
    const sun = Light.sun({ direction: old.direction, intensity: old.intensity, color: old.color,
      shadowsQuality: q.shadows, shadowDistance: q.shadowDist })
    old.destroy(); scene.add(sun)
  }
}
```
Не проверено на телефоне: реальные fps профилей, `dynamicResolution`, цена AO/TAA на мобильном GPU.
Мерить `device.statsOverlay = true` на устройстве; на Маке — `CREATOR_PERF=1`.
