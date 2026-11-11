#!/usr/bin/env python3
"""Локальная копия документации le.codes: по файлу markdown на страницу + INDEX.md.

Скачивает https://le.codes/llms-full.txt (все страницы подряд, каждая начинается с
`<!-- https://le.codes/docs/<путь> -->`) и https://le.codes/llms.txt (карта с однострочными
описаниями), затем пишет:

  <skill>/docs/<путь>.md     например docs/api/ui/styling.md, docs/guide/cli.md
  <skill>/docs/INDEX.md      путь — заголовок — описание, строка на страницу
  <skill>/docs/llms.txt      карта как есть
  <skill>/docs/VERSION       дата скачивания + версия lecodes CLI

Запуск из корня проекта:  python3 -I .claude/skills/lecodes/scripts/update-docs.py
"""
import datetime
import os
import re
import shutil
import subprocess
import sys
import urllib.request

BASE = "https://le.codes"
SKILL_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DOCS = os.path.join(SKILL_DIR, "docs")
# "<!-- https://le.codes/docs/api/ui/styling -->" или, для страниц CLI / cookbook,
# "<!-- https://le.codes/docs/api/cli/agents.md — lecodes CLI -->"
MARK = re.compile(r"^<!-- (https://le\.codes/docs/\S+?)(?:\.md)?(?: — (.*?))? -->\s*$")


def fetch(url: str) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": "lecodes-docs-mirror"})
    with urllib.request.urlopen(req, timeout=120) as r:
        return r.read().decode("utf-8")


def main() -> int:
    full = fetch(f"{BASE}/llms-full.txt")
    llms = fetch(f"{BASE}/llms.txt")

    # описания из карты: "- [Title](https://le.codes/docs/....md): summary"
    summaries = {}
    for m in re.finditer(r"^- \[([^\]]+)\]\((https://le\.codes/docs/[^)]+?)\.md\)(?::\s*(.*))?$", llms, re.M):
        summaries[m.group(2)] = (m.group(1), (m.group(3) or "").strip())

    pages = []  # (url, строки)
    cur = None
    for line in full.splitlines():
        m = MARK.match(line)
        if m:
            if cur:
                pages.append(cur)
            url = m.group(1).rstrip("/")
            if url.endswith("/docs/guide"):
                url += "/index"
            if m.group(2) and url not in summaries:
                summaries[url] = ("", re.sub(r"^COOKBOOK recipe:\s*", "COOKBOOK: ", m.group(2)))
            cur = (url, [])
            continue
        if cur is not None:
            cur[1].append(line)
    if cur:
        pages.append(cur)
    if len(pages) < 20:
        print(f"! разобрано только {len(pages)} страниц — формат поменялся? docs не тронуты", file=sys.stderr)
        return 1

    tmp = DOCS + ".tmp"
    shutil.rmtree(tmp, ignore_errors=True)
    os.makedirs(tmp)
    index = []
    for url, lines in pages:
        # убрать завершающий разделитель страниц "---"
        while lines and lines[-1].strip() in ("", "---"):
            lines.pop()
        rel = url.removeprefix(f"{BASE}/docs/")
        path = os.path.join(tmp, rel + ".md")
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as f:
            f.write(f"<!-- {url}.md -->\n" + "\n".join(lines).strip() + "\n")
        title = next((l[2:].strip() for l in lines if l.startswith("# ")), rel)
        summary = summaries.get(url, ("", ""))[1]
        index.append(f"- {rel}.md — {title}" + (f" — {summary}" if summary else ""))

    with open(os.path.join(tmp, "INDEX.md"), "w", encoding="utf-8") as f:
        f.write("# Документация le.codes — локальная копия\n\n"
                "Строка на страницу: путь (от этой папки) — заголовок — описание.\n"
                "Рецепты (cookbook) — в api/cookbook/, CLI — в api/cli/, гайд — в guide/.\n\n")
        f.write("\n".join(sorted(index)) + "\n")
    with open(os.path.join(tmp, "llms.txt"), "w", encoding="utf-8") as f:
        f.write(llms)
    try:
        ver = subprocess.run(["lecodes", "--version"], capture_output=True, text=True, timeout=30).stdout
        ver = next((l for l in ver.splitlines() if l.startswith("lecodes-cli")), "lecodes-cli ?")
    except Exception:
        ver = "lecodes-cli ?"
    with open(os.path.join(tmp, "VERSION"), "w", encoding="utf-8") as f:
        f.write(f"fetched {datetime.date.today().isoformat()}\n{ver.strip()}\n")

    shutil.rmtree(DOCS, ignore_errors=True)
    os.rename(tmp, DOCS)
    print(f"✓ {len(pages)} страниц → {DOCS}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
