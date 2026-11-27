# UI-анимация: animateTo / Animation / easing (сверено с типами SDK 2.14.8)

Доки: `docs/api/ui/styling.md` («Animate an element»), `docs/api/animate/animate.md` (handle, clock),
`docs/api/animate/easings.md`. Типы: `types/ui/UINode.d.ts`, `types/animate/tween/{Animation,spec,easing}.d.ts`.

- `el.animateTo({ ...стиль, duration?, delay?, easing?, times?, loop?, loopMode?, commit?, clock? }): Animation` —
  от текущего к заданному, **сразу пишет** цель в стиль (`commit: false` — не писать, напр. перед `.hide()`).
  `el.animateFrom({...})` — от заданного к текущему стилю (вход), стиль не меняет. Возвращают handle, не элемент — цепочку завершают.
- Мета: `duration`/`delay` — **мс** (деф. 225); значение-массив = ключевые кадры (`opacity: [1, 0.3, 1]`, `times`);
  `loop: true | n`, `loopMode: "ping-pong"` (деф.) | `"restart"`; `clock: "ui"` (деф. у UI, идёт и на паузе) | `"game"` (`Time.scale`).
- Transform — строкой одного списка функций: `"translateY(24px)"` → `"translateY(0px)"`; в `"none"` — прыжок (кроме web).
- `Animation`: `play() pause() resume() seek(ms) finish() cancel()` (все → `this`), `onFinish(fn: (done: boolean) => void)`,
  `finished: Promise<boolean>` (true — дошла, false — cancel/замена/replay; не reject), `duration`, `time`, `progress`, `rate`, `playing`.
- **Нет `onEnd` / `onCancel` / `stop()`**: конец — `onFinish(done => …)` или `await a.finished`; отмену отличать по `done === false`.
  `onComplete` есть только у свободного `animate({ from, to, onUpdate, onComplete })`.
- `finish()` у **паузнутой** — ничего: сначала `resume()`. Новый `animateTo` на тот же prop забирает его у старого.
- Easing: имя | `"cubic-bezier(x1,y1,x2,y2)"` | `[x1,y1,x2,y2]` | `"steps(n)"` / `"steps(n, start)"` | функция; карта на prop:
  `easing: { opacity: "linear", transform: "outBack" }`. Деф. у `animateTo`/`Timeline` — CSS ease-in-out
  `cubic-bezier(0.42,0,0.58,1)`; у `animate()` — `linear`. Строка `"ease-in-out"` = `inOutQuad` (не то же).
- Имена: `linear smoothstep`, `in/out/inOut` × `Sine Quad Cubic Quart Expo Circ Back Elastic Bounce`
  (`outCubic`, `inOutSine`, `outBack`…); `ease`, `in`/`out`/`inOut`, `easeIn`/`easeOut`/`easeInOut` — алиасы Quad.
  Неизвестное имя → warn `[tween] unknown easing` и linear.
- `$class`-блоки стиля с `duration` — свой easing-строкой (деф. `smoothstep`), функцию туда нельзя.
- Материал 3D `animateTo` не имеет — `animate({ from: '#…', to: '#…', onUpdate: c => mat.color = [c[0], c[1], c[2], c[3]] })`.
- В flow: конечное состояние ловит `expect` (сам ждёт); середину — `frames`, см. skill `lecodes-flow-tests`, «Тайминг шагов».
