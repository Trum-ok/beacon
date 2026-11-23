# Старт нового проекта LeCodes

1. `lecodes init <dir>` (локально, без логина) → `cd` туда → `git init && git add -A && git commit -m init`.
2. Скопировать `.claude/skills/` и `.claude/agents/` из `/Users/trum/code/misk/larp/.claude/`
   (`.claude/settings.json` init создаёт сам).
3. Длинный `CLAUDE.md` от init заменить коротким описанием проекта (образец — `CLAUDE.md` в
   `/Users/trum/code/misk/larp/`): его содержимое уже есть в скиллах. `ls .lecodes/types`
   (нет → `lecodes update`).
4. До проектирования прочитать стартовые страницы трека: UI → `docs/guide/ui/*`; игра →
   `docs/api/cookbook/project-architecture.md`; бэкенд → skill `lecodes-ai`.
