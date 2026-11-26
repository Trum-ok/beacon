# audio — обёртка звука и эмбиенты

Импортирует только `core/`. Подключает `src/boot.ts` (`wireAudio`). Файлы — `assets/audio/`, сборка —
`_raw/audio/build-audio.sh`.

- `sound.ts` — обёртка `sound.loop/once/stop/volume/unlock` (`audio`, где есть, иначе `AudioPlayer`;
  кроссфейд, пауза при сворачивании); `installSound(scene)`.
- `catalog.ts` — `CATALOG`: id → файл, громкость, группа; `soundDef()`.
- `director.ts` — `wireAudio(scene)` — кто что играет (по `bus "mode"`, `"hold"` → `unlock`, `"flare"` →
  треск `crackle`).

Тесты: `audio` — эмбиент и костёр.
