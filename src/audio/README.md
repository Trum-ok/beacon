# audio — обёртка звука, каталог, звуки событий

Импортирует только `core/`. `installSound(scene)` (`sound.ts`) подключает `src/boot.ts`. Файлы —
`assets/audio/`, сборка — `_raw/audio/build-audio.sh`: море, колокол, гром, гудки, крушение — живые записи
freesound (`_raw/audio/*_src.*`, кладёт пользователь; без них — синтез), тема — Kevin MacLeod (CC BY,
подпись во вступлении), остальное и заглушки синтезирует `_raw/audio/gen_sfx.py` (стандартная библиотека python3).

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
- `catalog.ts` — `CATALOG`: id → файл, громкость, группа (`ambient` — море, `music` — тема и шторм:
  в группе одна петля, новая вытесняет старую кроссфейдом) / петля, `voices`, `bus` (`inside` / `thunder`,
  без поля — `outside`); `soundDef()`, `busOf()`.
- `cues.ts` — `installCues()`: единственный слушатель шины в области — какой звук на какое событие.

## Звуки на события (docs/DESIGN.md, «Звук и вибрация»)

| Событие | Звук (id → файл) |
|---|---|
| загрузка (вступление) | `music-theme` → `theme.mp3` (Gymnopedie No 1), группа `music`, вход 3 с |
| `night` | `music-theme` тише — 0,6 за 4 с (тихий вечер) |
| `stage` → `fog` | `music-theme` стихает за 10 с под эмбиент |
| `stage` → `storm` | `music-storm` → `storm.mp3` (дрон ля), вход 8 с, тихо под ветром |
| `dawn` | `music-theme` возвращается: кроссфейд со штормом 6 с (группа `music`) |
| загрузка, `night` | `ambient-sea` → `beach.wav`, петля 40 с; громкость 0,6 + 0,35 × ветер |
| `weather.wind` / `weather.rain` | слои `ambient-wind` → `wind.wav` (8 с), `ambient-rain` → `rain.wav` (6 с); громкость — сила × доля, шаг 0,05; тихо — плавно до нуля (дорожка живёт до рассвета) |
| `ship` → `lit` | `horn-near` (не чаще раза в 2,5 игровых с на корабль) |
| `call` | `horn-far` |
| `signal` | `signal` — два свистка вдали (корабль мигает, просит ответа) |
| `reply` | `flash` — «пшш-тинь»: луч поймал мигающего, маяк ответил; ответивший ещё гудит `horn-near` (`ship` → `lit`) |
| `warn` | `horn-warn` (на весь залив не чаще раза в 6 игровых с) |
| `ship` → `docked` | `bell` |
| `ship` → `wrecked` | `wreck` |
| `lightning` | `thunder` через 0,5 + (1 − сила) × 1,4 игровых с (по кадрам, не таймером) |
| `gull` | `gull` — один крик (не чаще `GULLS.cryGap` на чайку, `scene/gulls.ts`) |
| `again` («Ещё ночь», пролёт к фонарю, `scene/finale.ts`) | крик `gull` на 0,6 |
| `intro` (пролог, `scene/intro.ts`) | `dark` — ветер `ambient-wind` 0,5 (на палубе), `found` — лодка гудит `horn-near`, `gull` — крик `gull`, `enter` — ветер снова от погоды |
| `crank` | `ratchet` |
| `lampLow` | `click` |
| `wipe` | `wipe` — шорох тряпки и скрип по стеклу |
| `glass` → `wet` | `drip` — капли стучат по стеклу |
| `pin` | `click` — «Записки на стену» на рассвете |
| `share` | `click` — открытка ночи ушла в «Поделиться» |
| `page` | `page` — шорох бумаги без тона: лист стопки записок ушёл под низ (`ui/dawn.ts`) |
| `dawn` | ветер и дождь гаснут за 4 с, море стихает до 0,3 за 6 с, `gulls` |

Вибрация на те же события — `device/haptics.ts`.

## Лог

`[evt] sound loop|once|stop|volume <id> [громкость]`, `[evt] sound unlock engine|player`,
`[evt] sound pause|resume`, `[evt] sound error <id> …`, `[evt] sound bus <outside|inside|thunder>
lowpass|reverb|echo <Гц | mix | задержка с | off>`, `[evt] sound bus none`.

## Тесты

`smoke`; `sound` — море с загрузки, разблокировка касанием старта, рукоять (`ratchet`, `click`), тема с загрузки
(`music-theme` → `theme`), тише с ночью, стихает в тумане; ночь
сид 7 сценарием `guide`: гудок в луче, колокол, крушение с тревожным гудком, дальний гудок, ветер в
шторм, гром после молнии и его эхо, тревожный слой шторма (`music-storm`), кроссфейд в тему на
рассвете (`stop music-storm`), чайки на рассвете, снятие эффектов шин на рассвете (`expect.audio` +
`[evt] sound …`, `[evt] haptic …`). `glass` — lowpass шины `outside` закрывается до 1200 Гц, пока стекло
залито, и выключается после протирки. На слух (iOS) — разница заметна, без щелчков — только на телефоне.
На Android (AudioPlayer, пул) — задача #6.
