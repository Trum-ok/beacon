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
