# audio — обёртка звука и каталог

Импортирует только `core/`. `installSound(scene)` подключает `src/boot.ts`. Файлы — `assets/audio/`,
сборка — `_raw/audio/build-audio.sh`.

- `sound.ts` — обёртка `sound.loop/once/stop/volume/unlock` (`audio`, где есть, иначе `AudioPlayer`;
  кроссфейд, пауза при сворачивании, разблокировка первым касанием); `installSound(scene)`. Лог
  `[evt] sound …`.
- `catalog.ts` — `CATALOG`: id → файл, громкость, группа; `soundDef()`. Сейчас один звук —
  `ambient-sea` (`beach.wav`, море); пока никто его не играет.

Тесты: `smoke`.
