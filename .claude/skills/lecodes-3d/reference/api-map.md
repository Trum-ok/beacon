# 3D: задача → страница доков → ключевой API

Пути — от `.claude/skills/lecodes/docs/`; точные сигнатуры — `.lecodes/types/types/gl/` (типы новее доков).
Самое частое и грабли — в `../SKILL.md`.

| Задача | Док | API |
|---|---|---|
| Сцена, небо, туман, IBL, качество | `api/3d/scene.md` | `new Scene({skybox, fog, ibl, postProcessing, antialias, renderScale, dynamicResolution})`, `setFog`, `skybox=`, `environmentIntensity`, `warmRender`, `precompileShaders` |
| Узлы, трансформ, иерархия | `api/3d/node.md`, `api/conventions.md` | `new Node()`, `node.x/position/eulerAngles/quaternion`, `add`, `lookAt`, `worldPosition`, `destroy()` |
| Примитивы, своя геометрия, инстансинг | `api/3d/mesh.md`, `geometry.md` | `Mesh.box/sphere/plane({normal})`, `Mesh.from(geo)`, `new InstancedMesh(geo, n, opts).setAt(i,…).commit()` |
| Материалы, свечение, прозрачность | `api/3d/material.md`, `texture.md` | `Material.lit({color, roughness, metallic, emissive, emissiveNits})`, `unlit({transparent})`, `.mat` + `Material.load` |
| Свет и тени | `api/3d/light.md` | `Light.sun({direction, intensity, shadowsQuality, shadowDistance, shadowCascades})`, `Light.point/spot`, `light.intensity/color/direction` |
| Камера, follow, луч из тапа | `api/3d/camera.md`, `guide/3d/camera.md` | `scene.camera.position/lookAt/fov/far`, `camera.follow(node)`, `getRay`, `exposureCompensation`, `animateTo({fov})` |
| Постобработка | `api/3d/post-processing.md` | `scene.postProcessing.apply({toneMapping, lut, bloom, vignette, ambientOcclusion, depthOfField})`, `reset()` |
| GLB-модель, клоны, LOD | `api/3d/model.md`, `guide/3d/models.md` | `await Model.load(asset(…))`, `clone()`, `bone()`, `lod`, `lodCulling`, `castShadows` |
| Анимация | `api/3d/animation.md` | `anim.playLoop('Idle')`, `playLoop({Idle:0, Walk:1.5, Run:5}).value`, `await anim.play('Jump')`, `addLayer({mask})`, `rootMotion` |
| IK, ноги на земле, шаги | `api/3d/ik.md` | `bone.aspect(IK.TwoBone / IK.LookAt, …)`, `anim.feet.set({lock, ik})`, `anim.feet.onStep` |
| Ходьба персонажа | `api/3d/locomotion.md` | `.aspect(Shape,{capsule}).aspect(CharacterController).aspect(Locomotion,{animator, set, displacement})`, `loco.move(dir,{gait})` |
| Шарф, хвост, волосы | `api/3d/dynamic-bones.md` | `bone.aspect(DynamicBone, {stiffness, damping, gravity, angleLimit})`, `DynamicBoneCollider` |
| Частицы, шлейфы | `api/3d/particles.md` | `new Particles({rate, shape, startVelocity, lifetime, size, color: colorCurve(…), space, render, seed})`, `spawn(n)`, `new Trail({time, width: curve(…)})` |
| Физика, триггеры, raycast | `api/3d/physics.md`, `guide/3d/physics.md` | `.aspect(Shape,{box: halfExt}).aspect(Physics,{motion})`, `physics.applyImpulse`, `.aspect(Trigger)` + `'enter'`, `Physics.raycast` |
| Террейн | `api/3d/terrain.md` | `Terrain.create({size, cellSize, heights:(x,z)=>…, layers})`, `commit()`, `worldHeightAt`, `Shape {heightfield:true}` |
| Растительность | `api/3d/foliage.md` | `Model.load(src, {foliage:true})`, `Foliage.wind/fade/bend`; массово — `Scatter` (только в типах `gl/Scatter.d.ts`, не проверен) |
| Шум, лучи, плоскости, сид | `api/3d/ray-plane-noise.md`, `level.md` | `new Noise()` (`frequency`, `octaves`, `get/get3d`), `Level.rng(seed)`, `Level.scatter/line/grid` |
| Проезды, катсцены | `api/animate/timeline.md`, `animate.md` | `Timeline({clock:'game'}).add(node,{position:[[…],[…]], duration}).call(ms, fn).play()` |
| Сцена-файл, редактор | `api/3d/scene-files.md`, `api/cli/agents.md` | `defineScene({env, nodes})`, `await handle.load()/open()`, `use(Aspect, props)`, `lecodes scene` (MCP) |
| Поведение, сервисы, ИИ-состояния | `api/core/aspects.md`, `systems.md`, `state-machine.md`, `time.md` | `Aspect` (`update/updateBefore/updateFixed`, `static after`), `scene.system(S)`, `defineStates` + `StateMachine`, `Time.scale/paused` |
| Звук в пространстве | `api/3d/audio.md` | `AudioSource`, `audio.playAt` (файлы звука — `lecodes-assets`) |
| Много персонажей | `api/cookbook/many-characters-lod.md` | `lecodes assets doctor --lod 0.5,0.2 --lod-bones`, `model.lod`, `anim.lod`, `CREATOR_LOD_STATS=1` |

Ниже — сигнатуры, сверенные с типами SDK 2.14.8 (`types/gl/*.d.ts`, `types/runtime/device.d.ts`).
«Нет» — нет в SDK, не искать.

## Производительность рендера

| API | Где | Сигнатура и смысл |
|---|---|---|
| частота кадров | `device` | `device.setFrameRate(fps: number): void` — потолок кадров (и тика логики!); `0` = частота дисплея. Web/headless — no-op |
| оверлей FPS | `device` | `device.statsOverlay: boolean` — строка хоста: fps, «% even», мс GPU и main. Web/headless — `false` |
| vsync, Гц экрана | `device` | `device.setVsync(on): boolean` (только desktop); `device.displayRefreshRate: number` (0 на web) |
| масштаб 3D-буфера | `new Scene({…})` | `renderScale?: number` 0.25–1, UI в полном разрешении; `0.75` ≈ −45 % пиксельной работы. Headless игнорирует |
| динамическое разрешение | `new Scene({…})` | `dynamicResolution?: boolean \| { min?: number }` (min 0.5) — ужимает буфер при перегрузе; в тестах не включать |
| то же на лету | `scene` | `scene.setRenderOptions(renderScale: number, dynamicResolution?: boolean \| { min? }): void` |
| сглаживание | `Scene({ antialias, taa })` / `scene` | `antialias?: boolean \| 2 \| 4 \| "taa"` (mobile по умолчанию off); `scene.setAntialias(mode, scale?, taa?)`; `taa: { upscale 0.5–1, feedback, sharpness }` |
| depth-эффекты | `scene` | `scene.setDepthEffects(enabled: boolean): void` — soft particles и декали; off снимает depth pre-pass (~12 % кадра) |
| прогрев шейдеров | `scene` | `scene.precompileShaders(): Promise<void>` — после настройки солнца и тумана, под заставкой; `scene.warmRender(): Promise<void>` (без описания в типах) |
| LOD | `scene` | `scene.setLodBias(bias)`, `scene.setLodCulling(size)`; у модели `model.lod`, `model.lodCulling` |
| текстуры | `new Scene({…})` | `anisotropy?: number` (деф. 2), `maxTextureSize?: number` — до загрузки ассетов |

## Экран ↔ мир

| API | Сигнатура и смысл |
|---|---|
| `scene.camera.displaySize` | `[w, h]` логических px — единицы тача (`clientX/Y`) и `getRay`. `[0, 0]` до открытия сцены и на хосте без вьюпорта → нужен фолбэк (у нас 844×390, `src/device/input.ts`) |
| `camera.getRay(x, y)` | `→ Ray { origin: Vec3, dir: Vec3 (единичный), getPoint(t) }`; `camera.getViewDirection(x, y): Vec3` |
| `new Plane(normal, point)` | `intersectRay(ray): number \| null` — это **t**, не точка; `intersectLine`, `signedDistance`, `projectPoint` |
| `camera.setProjection({ fov?, near?, far? })` | → `this`; живые `fov`/`near`/`far`, `horizontalFov` (read-only). Аспект задаёт хост — **сеттера аспекта нет** |
| world → screen | **`worldToScreen`/`toScreen` нет.** `camera.projectionMatrix` на движковых хостах — нули. Собрать: ниже |

```ts
// экран → точка на воде (y = 0)
const water = new Plane([0, 1, 0], [0, 0, 0])
const ray = scene.camera.getRay(x, y), t = water.intersectRay(ray)
const hit = t === null ? null : ray.getPoint(t)          // null — луч в небо
// мир → экран (рецепт из api/3d/camera.md «world → screen»; глобального DEG2RAD нет — Mathf.DEG2RAD)
const cam = scene.camera, [w, h] = cam.displaySize
const ndc = Mat4.perspective(cam.fov * Mathf.DEG2RAD, w / h, cam.near, cam.far).mul(cam.worldMatrix.invert()).transformPoint(p)
const sx = (ndc.x + 1) / 2 * w, sy = (1 - ndc.y) / 2 * h  // точка за камерой тоже проецируется — проверять cam.forward
```

## Меши, геометрия, материалы

| API | Сигнатура и смысл |
|---|---|
| `Mesh.box/sphere/cylinder/capsule/plane(opts)` | общие `MeshOptions`: `material, position, eulerAngles, scale, name, castShadows, receiveShadows, renderPriority 0–7` |
| — box / sphere | `size?: Vec3Like \| number`; `radius, widthSegments, heightSegments` |
| — cylinder | `radius, radiusTop, radiusBottom, edges, smooth`; высота всегда 1 (Y −0.5…0.5) → `scale`. Конус = `radiusTop: 0` |
| — capsule / plane | `radius, length, widthSegments, capSegments`; plane — только `normal` (деф. `[0,0,1]`, стоит вертикально), размер — `scale` |
| torus / ring / disc / cone | **Нет.** Кольцо, диск — своя `Geometry`; конус — cylinder с `radiusTop: 0` |
| `new Geometry(vertices, normals, indices: Uint16Array, uv)` | `Geometry.box/sphere/cylinder/capsule/plane/fromData/load`; `.translate/.scale/.scaleUV`; `colors?: Uint8Array` RGBA на вершину; `kind = "triangles"\|"edges"\|"vertices"`; ≤ 65535 вершин |
| `mesh.setGeometry(geo): this` | динамическая геометрия: правка буферов ничего не меняет, пока не вызван `setGeometry` (пересобирает буферы, узел/материал остаются); `Mesh.from(geo, opts)` |
| `new InstancedMesh(geo, count, MeshOptions)` | `setAt(i, { position, rotation (quat, главнее), eulerAngles, scale })`, `setMatrixAt`, `setMatrices(f32, offset)`, `hideAt(i)`, `matrixAt(i)`, `commit()` (раз в кадр), `dirty`, `setShadows(cast, receive?)`. Все скрыты до `setAt`; **нет на Web Lite и в headless** |
| `Material.lit(opts)` | `color, map, roughness, metallic, emissive (ColorInput; [r,g,b] > 1 = HDR), emissiveNits, emissiveBake` + состояние ниже |
| `Material.unlit(opts)` | `color, map, transparent` (альфа в `color` работает только с ним) + состояние ниже |
| состояние материала | `depthTest, depthWrite, doubleSided, stencil` — в опциях `lit/unlit` или сеттеры `mat.doubleSided = true` (write-only) |
| tint / перекраска | **отдельного `tint` нет**: `mat.color = …` (write-only; общий материал перекрасит всех), плавно — `animate({ from: '#…', to: '#…', onUpdate: c => mat.color = [...c] })`. Свои uniform — `mat.set(key, v)` у `.mat` |
| `Model` + материал | `node.setMaterial(mat, slot?)`, `getMaterial(slot?)`, `node.material` — у корня и внутренних узлов (`model.traverse`, `model.bone(name)`); до назначения `material` = null (glTF-материал остаётся нативным) |
| туман | `new Scene({ fog: { color (тинт к ambient, не абсолют), start, density, height, heightFalloff, maxOpacity, cutoff, fromEnvironment } })`; на лету `scene.setFog(opts \| false)` |
