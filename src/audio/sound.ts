// Вход области audio: обёртка звука (`player.ts`), шины микшера (`buses.ts`) и звуки на события ночи (`cues.ts`).
// `installSound(scene)` подключает `src/boot.ts`.
import { installBuses } from "./buses"
import { installCues } from "./cues"
import { installPlayer } from "./player"

export { sound, type SoundId, type SoundOptions } from "./player"

/** Разблокировка звука касанием, тишина при сворачивании, фон и отклики на события шины. */
export const installSound = (scene: Scene): void => {
  installPlayer(scene)
  installBuses() // шины: залив глохнет за мокрым стеклом, комната гулкая
  installCues()
}
