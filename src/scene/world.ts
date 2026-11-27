// 3D-сцена — заглушка-каркас: ночной залив. Тёмно-синее небо (сказочно-синее, не чёрное), туман,
// плоскость воды, цилиндр-маяк с горящим фонарём, лунный свет. Камера неподвижна.
// Всё здесь — временные примитивы: модели, вода, луч и корабли придут отдельными задачами.

/** Палитра ночи. */
const NIGHT = {
  sky: "#22365e",
  fog: "#5a79b0",
  water: "#1d3a63",
  tower: "#e8e2d4",
  lamp: "#ffd27a",
  moon: "#b8cdf2",
}

/** Где стоит маяк и какой он высоты, м. */
const TOWER = { x: -7, z: -4, height: 9, radius: 0.9 }

/** Создаёт ночную сцену с водой, маяком и светом. Открывает `src/boot.ts`. */
export const createWorld = (): Scene => {
  const scene = new Scene({
    skybox: NIGHT.sky,
    fog: { color: NIGHT.fog, density: 0.02, start: 8, heightFalloff: 0.08, height: 0 },
    environmentIntensity: 9000,
    postProcessing: { toneMapping: "neutral", bloom: { intensity: 0.25, levels: 6 } },
  })

  // лунный свет — холодный и мягкий
  scene.add(Light.sun({ direction: [0.4, -0.5, -0.75], color: NIGHT.moon, intensity: 14000, shadowsQuality: 1, shadowDistance: 60 }))

  // вода — плоскость до горизонта (заглушка)
  scene.add(
    Mesh.plane({
      name: "water",
      normal: [0, 1, 0],
      scale: 400,
      material: Material.lit({ color: NIGHT.water, roughness: 0.6 }),
      castShadows: false,
    }),
  )

  // маяк — башня-цилиндр и фонарь наверху
  scene.add(
    Mesh.cylinder({
      name: "lighthouse",
      radius: TOWER.radius,
      radiusTop: TOWER.radius * 0.7,
      position: [TOWER.x, TOWER.height / 2, TOWER.z],
      scale: [1, TOWER.height, 1],
      material: Material.lit({ color: NIGHT.tower, roughness: 0.7 }),
    }),
  )
  scene.add(
    Mesh.sphere({
      name: "lighthouse-lamp",
      radius: 0.7,
      position: [TOWER.x, TOWER.height + 0.5, TOWER.z],
      material: Material.lit({ color: NIGHT.lamp, emissive: NIGHT.lamp, emissiveNits: 40000 }),
      castShadows: false,
    }),
  )
  const lamp = Light.point({ color: NIGHT.lamp, intensity: 60000, range: 30, baked: false })
  lamp.position = [TOWER.x, TOWER.height + 0.5, TOWER.z]
  scene.add(lamp)

  // неподвижный план: залив до горизонта, маяк слева
  scene.camera.position = [0, 5, 14]
  scene.camera.lookAt([-2, 2.5, -6])
  return scene
}
