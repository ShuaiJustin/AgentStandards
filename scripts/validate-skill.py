"""Offline validation of a detached, single-file role skill."""
import pathlib
import re
import sys

root = pathlib.Path(sys.argv[1])
text = (root / 'SKILL.md').read_text(encoding='utf-8')
front = re.match(r'^---\n([\s\S]+?)\n---(?:\n|$)', text)
if not front:
    raise SystemExit('Missing YAML frontmatter')
name = re.search(r'^name:\s*([a-z0-9]+(?:-[a-z0-9]+)*)\s*$', front[1], re.M)
description = re.search(r'^description:\s*\S.+$', front[1], re.M)
if not name or not description:
    raise SystemExit('Invalid name or description')
print('Detached skill metadata passed')
