# `lecodes assets` — подкоманды и флаги (шпаргалка)

Сжато из `lecodes assets <cmd> --help` (lecodes-cli 2.14.3, 2026-11-24) и README пакета
`~/.lecodes/peers/node_modules/lecodes-assets/README.md` (там — объяснения алгоритмов: retarget,
merge, Unity/Unreal). При сомнении — `--help`: он генерируется из кода, всегда полный.
[пров.] = запускалось в песочнице на сгенерированных файлах.

Внешние зависимости: KTX2 → KTX-Software (`toktx` или `ktx` ≥ 4.4; ищется в `$KTX_TOKTX`/`$KTX_TOOL`,
`/usr/local/bin`, `/opt/homebrew/bin`, PATH); `sky` → cmgen (сам докачивается в `~/.lecodes/cmgen`,
первый вызов — даже `--help`); что из этого есть на машине — «Окружение» в skill `lecodes`; `sharp` (необязателен) — только для экзотических
форматов текстур (PNG/JPEG проходят, TGA/BMP декодируются сами). Blender не нужен.

## Что принимает на вход

| Команда | Вход |
|---|---|
| `convert` | FBX, GLB, Unreal `.uasset`, BVH; `--clips` — только FBX / `.uasset` (GLB → «ufbx: Unrecognized file format» [пров.]) |
| `probe` | FBX, GLB, `.uasset` |
| `doctor`, `unwrap` | GLB, папка или glob в кавычках |
| `retarget --from` | FBX, GLB, `.uasset`, BVH |
| `sky` | equirect `.hdr` / `.exr` |
| `terrain-pack` | файлы альбедо или папки (Unity: `*Albedo*` + `*Normal*`) |

## convert — в GLB, готовый для LeCodes

`-o out.glb` (по умолчанию рядом с входом). FBX читается ufbx: единицы → метры, Y-up, анимации
запекаются 30 fps; текстуры встраиваются (ищутся рядом с FBX и в `textures/`).

- Клипы: `--clips a.fbx …` (globs, папки) — по ИМЕНИ КОСТИ, только тот же скелет;
  `--clip-names n1 n2 …`; `--drop-model-clips` (Mixamo T-pose клип модели; на GLB-модели не
  сработал [пров.]); `--rename clipBone=modelBone`. Имя клипа: имя стека, а если оно общее
  (`mixamo.com`, `Take 001`) — имя файла [пров.]. Вывод в тот же файл, что вход, работает [пров.].
- Модульный персонаж: `--merge-skins shirt.fbx boots.fbx` — скиннутые части на один скелет.
- Файл «много вариантов»: `--list-nodes [глубина]`, `--keep <узел> …` (+ перенос опоры: центр
  X/Z = 0, низ Y = 0; `--no-ground` — оставить как в файле), `--split [папка]` — по GLB на узел
  верхнего уровня [пров.].
- Unity-паки: `.mat` рядом с FBX читаются для настоящих PBR-текстур (`--unity-mats`, `--no-unity`,
  `--unity-index`). Unreal: `--skeleton`, `--content-root`, `--lod-level`, `--no-textures`,
  `--no-normal-flip`.
- Плюс все проходы doctor (ниже) прямо в convert.

## probe — что внутри

Узлы, кости, меши (вершины, треугольники, размер), материалы, текстуры, клипы с root motion,
«bind sanity», **world size** с подсказкой единиц [пров.]. FBX: «file unit … converted to meters».
`--filmstrip [out.png]` — CPU-скиннинг PNG-ленты клипов без GPU [пров.]: `--clip <имя>`,
`--frames N` (6), `--view side|front|top|threequarter|lowfront`, `--bones`, `--cell px`.

## doctor — анализ и починка GLB

Без флагов — только отчёт (lossless / lossy / blocking; exit 1 при blocking). Любой флаг-изменение
пишет `<in>.fixed.glb` / `<in>.ktx2.glb` или `-o`. Несколько входов + `-o папка/` → в папке
`<имя>.fixed.glb` [пров.]. `--dump [папка]` — выгрузить текстуры.

| Флаг | Что делает |
|---|---|
| `--fix` | лимит костей (`--target`, 256) + нормализация текстур |
| `--max-size N` | потолок текстуры (2048); перекодирует, PNG без альфы → JPEG [пров.] |
| `--ktx2` (= `--ktx2-hq`) | цвет → ETC1S, карты данных → UASTC; нужен KTX-Software (иначе exit 2 [пров.]) |
| `--ktx2-uastc` | всё в UASTC, ~8× больше — для «героев» крупным планом |
| `--fix-metallic` | обнулить metallic без MR-текстуры (иначе чёрное без IBL) [пров.] |
| `--fix-emissive` | убрать emissive = альбедо («×2 ярче, плоско») [пров.] |
| `--unlit` | `KHR_materials_unlit`: плоский цвет без света (стилизация) [пров.] |
| `--fix-scale` | угадать единицы (см/мм/дюйм/фут/0.01-armature) — берёт НАИМЕНЬШУЮ поправку, 150-см куб принял за футы [пров.] |
| `--scale N` / `--scale-to M` | явный множитель / наибольший размер = M метров [пров.]; запекается в данные, узлы не меняются |
| `--merge` | все части → 1 примитив на класс материала, текстуры → атласы (факторы запекаются) [пров.]; `--atlas-size`, `--atlas-uniform`, `--atlas-pad`, `--merge-exclude <regex>` (части, которые игра прячет/меняет) |
| `--trim-cards` | обрезать карточки листвы по непрозрачному; запускать вместе с `--ktx2`, не после |
| `--lod 0.5,0.2` | уровни LOD `<mesh>_LOD1…` (меши ≥ 2000 треуг.); `--lod-bones`; `--impostor …` |

## retarget — клипы с ДРУГОГО скелета

`lecodes assets retarget target.glb --from donor.fbx [флаги] -o out.glb` (по умолчанию
`<target>.retargeted.glb`).
- Карта: `--map auto` (из формы скелетов; гуманоиды — через аватары) | `--map map.json`;
  `--auto-map [out.json]` — вывести карту в файл для правки; `--skeletons` — оба списка костей;
  `--avatar`, `--donor-avatar`.
- Клипы донора: `--clips a b …` (только эти), `--keep-clips` (оставить свои), `--clip-names`,
  `--prefix`, `--donor-rig` (клипы-файлы без меша), `--anim` (Unity `.anim` / UE AnimSequence).
- Перенос: `--ik none|legs|hands` (legs по умолчанию), `--root-motion auto|hips|root|none`
  (`none` = на месте), `--root-rotation none|yaw`, `--loop` (циклы), `--no-plant`, `--stand K`,
  `--min-knee DEG`, `--twist N|off`, `--fps`.
- Гуманоид ли риг: `lecodes assets avatar model.glb` (игрушечный 3-костный риг → «not a humanoid» [пров.]).
- Мирроринг: `lecodes assets mirror model.glb --clips stop --suffix _M`; метки шагов: `marks`.

## sky — небо и IBL из HDR

`lecodes assets sky env.hdr|.exr -o dir` → `sky.ktx` (рисуемое небо, KTX1 cubemap) + `ibl.ktx`
(свет + SH) [пров.]. `--size N` (512 → 6 МБ; 256 → 1.5 МБ [пров.]), `--ibl-size N` (256 → 2 МБ;
128 → 0.5 МБ [пров.]), `--name`, `--ibl-name`, `--ibl-only`, `--no-sun` (убрать солнце из IBL, если
в сцене свой `Light.sun`). Печатает высоту солнца, оттенок, `environmentIntensity` и направление
света для сцены; без солнечного диска предупреждает, что направление — просто самое яркое место.

## terrain-pack — слои террейна

`lecodes assets terrain-pack <слой|папка> … -o dir` (по умолчанию `./terrain`): ≤ 4 слоя →
`<слой>.ktx2` (шероховатость в альфе) + `normals01.ktx2` / `normals23.ktx2` (нормали парами в RG/BA).
`--normals n0 n1 …` (прочерк «-» парсер не принимает [пров.] — называть `<слой>_normal.png`, тогда
угадывается [пров.]), `--roughness …`, `--names …`, `--size N` (1024), `--quality 0–4`, `--png`
(без KTX-Software) [пров.], `--flip-y` (DirectX-нормали). Печатает фрагмент `Terrain.create` —
пути в нём относительно папки вывода.

## Прочее

- `geometry model.glb [--origin bottom] [--scale N]` → `x.geometry.json` для `Geometry.load`
  (обломки/монетки в частицах; ≤ 65535 вершин).
- `unwrap` — UV для lightmap (`lecodes lightmap bake` делает сам).
- `unpack pkg.unitypackage`, `scene map.unity [--project .]`, `unreal ls|tex|mat|wav` — Unity/Unreal-паки.
- `bvh model.glb --clip walk -o walk.bvh` — клип в BVH.

## Проверено в песочнице (как воспроизвести)

GLB генерировались `@gltf-transform/core` из `~/.lecodes/peers/node_modules` (node, `createRequire`),
FBX — вручную ASCII FBX 7.4 (только скелет `mixamorig:*` + кривая поворота, стек `mixamo.com`),
текстуры/HDR/звук — `ffmpeg -f lavfi` (testsrc2, gradients → `-pix_fmt gbrpf32le x.hdr`, sine,
anoisesrc). Сцена с hero/crate/небом/террейном/звуком смотрелась `lecodes render --desktop --script`.
