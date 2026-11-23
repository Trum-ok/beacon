#!/usr/bin/env python3
"""Локальная копия документации le.codes: по файлу markdown на страницу + INDEX.md.

Список страниц — https://le.codes/llms-full.txt (страницы подряд, каждая с
`<!-- https://le.codes/docs/<путь> -->`) ∪ https://le.codes/sitemap.xml; текст каждой — её
свежий `<url>.md` (llms-full отстаёт и служит только запасом); описания — https://le.codes/llms.txt
и `summary:` из шапки страницы. Пишет:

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
from concurrent.futures import ThreadPoolExecutor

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

    # llms-full.txt на сайте отстаёт (на 2026-11-24 — от 9 ноября), а отдельные страницы
    # <url>.md свежие, и часть страниц (ai, keys, notifications, …) есть только в sitemap.
    # Поэтому список = llms-full ∪ sitemap, а текст каждой страницы берётся из её .md;
    # llms-full — запасной текст, если .md не скачался.
    known = {url: lines for url, lines in pages}
    try:
        sitemap = fetch(f"{BASE}/sitemap.xml")
    except Exception as e:
        print(f"! sitemap.xml не скачан ({e}) — только llms-full.txt", file=sys.stderr)
        sitemap = ""
    for rel in set(re.findall(r"https://le\.codes/docs/((?:api|guide)(?:/[a-z0-9_-]+)*)/?<", sitemap)):
        url = f"{BASE}/docs/{rel}"
        if rel in ("api", "guide"):
            url += "/index"
        known.setdefault(url, None)

    def one(url):
        try:
            text = fetch(url + ".md")
        except Exception as e:
            return url, None, str(e)
        meta = re.match(r"\A---\n(.*?)\n---\n", text, re.S)
        summary = ""
        if meta:
            sm = re.search(r"^summary:\s*(.+)$", meta.group(1), re.M)
            summary = sm.group(1).strip() if sm else ""
            text = text[meta.end():]
        text = re.sub(r"\]\(/docs/", f"]({BASE}/docs/", text)   # ссылки — абсолютные
        return url, (text.splitlines(), summary), None

    fresh, stale, missing = 0, [], []
    with ThreadPoolExecutor(max_workers=8) as ex:
        for url, got, err in ex.map(one, sorted(known)):
            if got:
                known[url] = got[0]
                fresh += 1
                if got[1] and not summaries.get(url, ("", ""))[1]:
                    summaries[url] = ("", got[1])
            elif known[url] is not None:
                stale.append(url.removeprefix(f"{BASE}/docs/"))
            else:
                missing.append(url.removeprefix(f"{BASE}/docs/"))
                del known[url]
    pages = sorted(known.items())
    print(f"· {fresh} страниц из .md" + (f"; из llms-full (старые): {', '.join(stale)}" if stale else ""))
    if missing:
        print(f"! не скачаны: {', '.join(missing)}", file=sys.stderr)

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
