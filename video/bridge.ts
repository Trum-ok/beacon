// Точка входа ролика (#103): тот же «Маяк», но пролог снят с мостика — камера в рубке лодки за мокрым
// стеклом (`src/scene/bridge.ts`). Только для кадров:
//   bash .claude/skills/lecodes/scripts/lq.sh lecodes render --desktop --entry video/bridge.ts \
//     --script video/bridge.script.json --width 844 --height 390 --out-dir video/shots
// Публикуемая игра — `main.ts`, этот файл в неё не входит.
import { boot } from "../src/boot"
import { VIDEO } from "../src/core/video"
import { RENDER } from "../src/scene/world"

// кадры ролика — 3D в полном разрешении (в игре 0,75 и динамическое)
Object.assign(RENDER, { scale: 1, dynamic: false })
VIDEO.bridge = true
VIDEO.quiet = true
VIDEO.dark = true
boot()
