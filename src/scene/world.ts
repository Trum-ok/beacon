// 3D-сцена: небо, свет, земля. Биомы, туман и профили качества «лежит» / «смотрит» — здесь же
// позже (#16, #23). Тропа — `trail.ts`, герой — `hero.ts`, камера — `camera.ts`.

/** Палитра одного (пока) биома. */
export const PALETTE = {
  sky: "#9fd3e8",
  ground: "#8cc46a",
  sun: "#fff1d6",
}

/** Создаёт сцену с небом, солнцем и землёй-плоскостью. Сцену открывает boot. */
export const createWorld = (): Scene => {
  const scene = new Scene({ skybox: PALETTE.sky })
  scene.add(
    Light.sun({ direction: [-0.4, -1, -0.6], color: PALETTE.sun, shadowsQuality: 1 }),
    Mesh.box({
      name: "ground",
      size: [2000, 0.2, 2000],
      position: [0, -0.1, 0],
      material: Material.lit({ color: PALETTE.ground, roughness: 1 }),
      receiveShadows: true,
    }),
  )
  return scene
}
