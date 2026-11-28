# audio — обёртка звука, каталог, звуки событий

Импортирует только `core/`. `installSound(scene)` (`sound.ts`) подключает `src/boot.ts`. Файлы —
`assets/audio/`, сборка — `_raw/audio/build-audio.sh` (море — из исходника freesound; остальное
синтезирует `_raw/audio/gen_sfx.py`, только стандартная библиотека python3).

- `sound.ts` — вход: `installSound(scene)` = `installPlayer` + `installBuses` + `installCues`; реэкспорт `sound`.
- `buses.ts` — `installBuses()` (#105): шины микшера `audio.bus`. `outside` (залив: море, ветер, дождь,
  гудки, колокол, крушение, чайки) и `thunder` (гром) глохнут по заливке стекла: `glass` квантуется
  шагом 0,1, чище 0,1 — фильтр выкл., дальше lowpass 8 кГц → 1,2 кГц (экспонента); мах открывает обратно.
  `inside` (рукоять, щелчок, вспышка, протирка, капли) — лёгкий reverb маленькой комнаты. Молния — эхо
  шины `thunder` по силе (ближе — короче и гуще). Рассвет: reverb и эхо выкл., lowpass открывается по
  шагу раз в 250 мс. Только где `audio.supported`; на AudioPlayer — `[evt] sound bus none`.
- `player.ts` — обёртка `sound.loop/once/stop/volume/unlock` (`audio`, где есть, иначе `AudioPlayer`;
  кроссфейд, пауза при сворачивании, разблокировка первым касанием или событием `night`). На
  AudioPlayer-бэкенде (Android, веб) короткие звуки играет пул заранее созданных плееров (`voices` из
  каталога, по умолчанию 2). Прогрев — во время вступления (`WARM`: по звуку раз в 120 мс): клипы
  микшера декодируются, плееры пула создаются; играть звук по-прежнему начинает только разблокировка.
  Лог `[evt] sound …`.
- `catalog.ts` — `CATALOG`: id → файл, громкость, группа / петля, `voices`, `bus` (`inside` / `thunder`,
  без поля — `outside`); `soundDef()`, `busOf()`.
- `cues.ts` — `installCues()`: единственный слушатель шины в области — какой звук на какое событие.

## Звуки на события (DESIGN.md, «Звук и вибрация»)

| Событие | Звук (id → файл) |
|---|---|
| загрузка, `night` | `ambient-sea` → `beach.wav`, петля 40 с; громкость 0,6 + 0,35 × ветер |
| `weather.wind` / `weather.rain` | слои `ambient-wind` → `wind.wav` (8 с), `ambient-rain` → `rain.wav` (6 с); громкость — сила × доля, шаг 0,05; тихо — плавно до нуля (дорожка живёт до рассвета) |
| `ship` → `lit` | `horn-near` (не чаще раза в 2,5 игровых с на корабль) |
| `call` | `horn-far` |
| `signal` | `signal` — два свистка вдали (корабль мигает, просит ответа) |
| `reply` | `flash` — «пшш-тинь» вспышки (и мимо тоже); ответивший ещё гудит `horn-near` (`ship` → `lit`) |
| `warn` | `horn-warn` |
| `ship` → `docked` | `bell` |
| `ship` → `wrecked` | `wreck` |
| `lightning` | `thunder` через 0,5 + (1 − сила) × 1,4 игровых с (по кадрам, не таймером) |
| `gull` | `gull` — один крик (не чаще `GULLS.cryGap` на чайку, `scene/gulls.ts`) |
| `crank` | `ratchet` |
| `lampLow` | `click` |
| `wipe` | `wipe` — шорох тряпки и скрип по стеклу |
| `glass` → `wet` | `drip` — капли стучат по стеклу |
| `pin` | `click` — «Записки на стену» на рассвете |
| `dawn` | ветер и дождь гаснут за 4 с, море стихает до 0,3 за 6 с, `gulls` |

Вибрация на те же события — `device/haptics.ts`.

## Лог

`[evt] sound loop|once|stop|volume <id> [громкость]`, `[evt] sound unlock engine|player`,
`[evt] sound pause|resume`, `[evt] sound error <id> …`, `[evt] sound bus <outside|inside|thunder>
lowpass|reverb|echo <Гц | mix | задержка с | off>`, `[evt] sound bus none`.

## Тесты

`smoke`; `sound` — море с загрузки, разблокировка касанием старта, рукоять (`ratchet`, `click`), ночь
сид 7 сценарием `guide`: гудок в луче, колокол, крушение с тревожным гудком, дальний гудок, ветер в
шторм, гром после молнии и его эхо, чайки на рассвете, снятие эффектов шин на рассвете (`expect.audio` +
`[evt] sound …`, `[evt] haptic …`). `glass` — lowpass шины `outside` закрывается до 1200 Гц, пока стекло
залито, и выключается после протирки. На слух (iOS) — разница заметна, без щелчков — только на телефоне.
На Android (AudioPlayer, пул) — задача #6.
