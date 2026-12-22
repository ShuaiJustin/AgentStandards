"""Verify the portable export manifest and classify sensitive-content hits.

This verifier is offline, read-only, and prints no matching values.
"""
from __future__ import annotations
import collections
import hashlib
import json
import os
import pathlib
import re
import stat
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
RULES = {
    'credential-material': re.compile(r'-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----|\b(?:gh[pousr]_[A-Za-z0-9_]{15,}|github_pat_[A-Za-z0-9_]{15,}|sk-[A-Za-z0-9_-]{16,}|AKIA[A-Z0-9]{16})\b'),
    'network-address': re.compile(r'(?:https?|wss?|ssh|ftp)://[^\s<>`"\x27]+|\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?', re.I),
    'personal-absolute-path': re.compile(
        r'(?<![\w])(?:[A-Z]:[\\/][^\s<>"\x27\x60]*|/(?:Users|home|www|mnt|roo' + 't)/[^\s<>"\x27\x60]*'
        + r'|~[\\/][^\s<>"\x27\x60]*|%USER' + r'PROFILE%(?:[\\/][^\s<>"\x27\x60]*)?'
        + r'|[$]HOME(?:[\\/][^\s<>"\x27\x60]*)?|\\\\[^\\/\s]+[\\/][^\s<>"\x27\x60]+)', re.I),
    'email-address': re.compile(r'\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b', re.I),
    'internal-record-id': re.compile(r'\b(?:orca_session_id:|ctx_|task_|msg_|repo-|folder:|term_|bot_)[A-Za-z0-9:_-]{6,}|\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b', re.I),
    'database-connection-setting': re.compile(r'(?:Data Source|Initial Catalog|User ID|Password|Server)\s*=\s*[^;\r\n]+;', re.I),
}

def files(root):
    entries = []
    for child in sorted(os.scandir(root), key=lambda e: e.name.casefold()):
        if child.name == '.git':
            continue
        p = pathlib.Path(child.path)
        info = child.stat(follow_symlinks=False)
        if stat.S_ISLNK(info.st_mode) or getattr(info, 'st_file_attributes', 0) & getattr(stat, 'FILE_ATTRIBUTE_REPARSE_POINT', 1024):
            raise RuntimeError('Link paths are not part of the export profile')
        if child.is_dir(follow_symlinks=False):
            entries.extend(files(p))
        elif child.is_file(follow_symlinks=False):
            entries.append(p)
        else:
            raise RuntimeError('Non-regular export file')
    return entries

def scan_text(text):
    return {name: len(rule.findall(text)) for name, rule in RULES.items() if rule.search(text)}

def main():
    manifest = json.loads((ROOT / 'EXPORT-MANIFEST.json').read_text(encoding='utf-8'))
    expected = {row['path']: row for row in manifest['files']}
    actual = {p.relative_to(ROOT).as_posix(): p for p in files(ROOT) if p.name != 'EXPORT-MANIFEST.json'}
    failures = []
    hits = collections.Counter()
    if set(expected) != set(actual):
        failures.append('Manifest path set differs')
    if (manifest['profile'] != 'portable-core-six-adapters-five-roles'
            or manifest['version'] != (ROOT / 'VERSION').read_text(encoding='utf-8').strip()
            or manifest['file_count_including_manifest'] != len(actual) + 1
            or len(expected) != len(manifest['files']) or manifest['manifest_self_excluded'] is not True):
        failures.append('Manifest metadata differs')
    for rel, p in actual.items():
        parts = pathlib.PurePosixPath(rel).parts
        if any(x.lower() in ('memory', 'memories', 'logs', 'screenshots', 'backups', 'incoming') for x in parts):
            failures.append('Forbidden export path')
        if p.stem.lower() == 'memory' or p.suffix.lower() in ('.log', '.bak', '.jsonl', '.png', '.jpg'):
            failures.append('Forbidden export material')
        data = p.read_bytes()
        if b'\r' in data:
            failures.append('Expected LF')
        if rel.endswith('/.agents/mcp/catalog.json'):
            catalog = json.loads(data)
            if (catalog['default_enabled'] is not False or catalog['configuration_included'] is not False
                    or catalog['servers'] != []):
                failures.append('MCP catalog must be empty and disabled')
        if rel.endswith('/.agents/skills-optional/manifest.json'):
            optional = json.loads(data)
            if optional['default_enabled'] is not False or optional['packs'] != {}:
                failures.append('Optional packs must be empty and disabled')
        if data.startswith(b'\xef\xbb\xbf') or b'\0' in data:
            failures.append('Invalid text encoding or binary material')
        try:
            text = data.decode('utf-8')
        except UnicodeDecodeError:
            failures.append('Invalid UTF-8 material')
            continue
        hits.update(scan_text(text))
        row = expected.get(rel)
        if row and (len(data) != row['bytes'] or hashlib.sha256(data).hexdigest() != row['sha256']):
            failures.append('Manifest content differs')
    for p in files(ROOT):
        if p.name == 'EXPORT-MANIFEST.json':
            hits.update(scan_text(p.read_text(encoding='utf-8')))
    print(json.dumps({'version': manifest['version'], 'files': len(actual) + 1, 'manifest_entries': len(expected), 'sensitive_categories': dict(hits), 'failure_categories': dict(collections.Counter(failures)), 'offline': True}, ensure_ascii=False))
    return 1 if failures or hits else 0

if __name__ == '__main__':
    raise SystemExit(main())
