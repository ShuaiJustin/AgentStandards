"""Validate six independent packages and installer behavior in a fresh TEMP root.

No inference, Bot messages, personal configuration changes, or production writes.
"""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

sys.stdout.reconfigure(encoding='utf-8')
HERE = Path(__file__).resolve().parent
MANIFEST = json.loads((HERE / 'skills.json').read_text(encoding='utf-8'))
VALIDATOR = Path(os.environ['SKILL_VALIDATOR_PATH']) if os.environ.get('SKILL_VALIDATOR_PATH') else (HERE.parent / 'scripts' / 'validate-skill.py')
TEMP = Path(tempfile.mkdtemp(prefix='agentstandards-orca-six-0625-'))
CHECKS = []
COMMANDS = []


def sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


def tree(root):
    return {str(p.relative_to(root)): sha(p) if p.is_file() else 'directory'
            for p in sorted(root.rglob('*'))}


def check(name, condition):
    CHECKS.append({'name': name, 'passed': bool(condition)})
    if not condition:
        raise AssertionError(name)


def run(action, name, skills, receipt=None, ok=True, script=None):
    args = ['node', str(script or HERE / 'install-skill.cjs'), action,
            '--skill', name, '--skills-dir', str(skills)]
    if receipt is not None:
        args += ['--receipt', str(receipt)]
    p = subprocess.run(args, capture_output=True, text=True, encoding='utf-8', timeout=15)
    data = json.loads(p.stdout if p.returncode == 0 else p.stderr)
    COMMANDS.append({'argv': args, 'exitCode': p.returncode, 'result': data,
                     'expectedRejection': not ok, 'inferenceRequests': 0})
    check(action + ':' + name + (':reject' if not ok else ':exit'), (p.returncode == 0) == ok)
    return data


def main():
    entries = MANIFEST['skills']
    check('five-unique-names', len(entries) == len({x['name'] for x in entries}) == 5)
    check('five-source-folders-only', {p.name for p in (HERE / 'skills').iterdir()} == {e['name'] for e in entries})
    for entry in entries:
        name = entry['name']
        source = HERE / 'skills' / name
        check(name + ':single-file-package', sorted(p.name for p in source.iterdir()) == ['SKILL.md'])
        check(name + ':manifest-hash', sha(source / 'SKILL.md') == entry['sha256'])
        # Detached copy: no sibling skills, references or AgentStandards files.
        detached = TEMP / ('detached-' + name)
        shutil.copytree(source, detached)
        if VALIDATOR.is_file():
            p = subprocess.run([sys.executable, str(VALIDATOR), str(detached)], capture_output=True, text=True, encoding='utf-8', timeout=15)
            COMMANDS.append({'argv': [sys.executable, str(VALIDATOR), str(detached)], 'exitCode': p.returncode, 'stdout': p.stdout.strip()})
            check(name + ':skill-creator-detached-validation', p.returncode == 0)
        else:
            raise RuntimeError('skill validator unavailable; set SKILL_VALIDATOR_PATH or provide scripts/validate-skill.py')
        project = TEMP / ('target-' + name)
        skills = project / '.agents' / 'skills'
        skills.mkdir(parents=True)
        custom = skills / 'user-owned'
        custom.mkdir()
        (custom / 'custom.txt').write_text('keep user customization\n', encoding='utf-8')
        receipt = TEMP / (name + '-install.json')
        baseline = tree(project)
        run('plan', name, skills)
        check(name + ':plan-no-writes', tree(project) == baseline and not receipt.exists())
        run('install', name, skills, receipt)
        check(name + ':one-independent-install', sorted(p.name for p in skills.iterdir()) == sorted(['user-owned', name]))
        check(name + ':installed-source-bytes', sha(skills / name / 'SKILL.md') == entry['sha256'])
        installed, receipt_hash = tree(project), sha(receipt)
        run('install', name, skills, receipt)
        check(name + ':idempotent-files-and-receipt', tree(project) == installed and sha(receipt) == receipt_hash)
        run('rollback', name, skills, receipt)
        check(name + ':rollback-to-baseline', tree(project) == baseline)
        rolled_receipt = sha(receipt)
        run('rollback', name, skills, receipt)
        check(name + ':idempotent-rollback', tree(project) == baseline and sha(receipt) == rolled_receipt)

    name = entries[0]['name']
    skills = TEMP / 'negative-skills'
    skills.mkdir()
    target = skills / name
    target.mkdir()
    (target / 'SKILL.md').write_text('user customization\n', encoding='utf-8')
    baseline = tree(skills)
    conflict_receipt = TEMP / 'conflict.json'
    run('install', name, skills, conflict_receipt, ok=False)
    check('conflict-preserves-customization-and-no-receipt', tree(skills) == baseline and not conflict_receipt.exists())
    (target / 'SKILL.md').unlink()
    target.rmdir()

    receipt = TEMP / 'edit-guard.json'
    run('install', name, skills, receipt)
    file = target / 'SKILL.md'
    original = file.read_bytes()
    file.write_bytes(original + b'\nlocal edit\n')
    baseline, receipt_hash = tree(skills), sha(receipt)
    run('rollback', name, skills, receipt, ok=False)
    check('rollback-preserves-later-edit', tree(skills) == baseline and sha(receipt) == receipt_hash)
    file.write_bytes(original)
    extra = target / 'user.txt'
    extra.write_text('new user file\n', encoding='utf-8')
    baseline = tree(skills)
    run('rollback', name, skills, receipt, ok=False)
    check('rollback-preserves-extra-files', tree(skills) == baseline and sha(receipt) == receipt_hash)
    extra.unlink()
    run('rollback', name, skills, receipt)

    # An identical preexisting skill remains user-owned even after rollback.
    shutil.copytree(HERE / 'skills' / name, target)
    baseline = tree(skills)
    identical_receipt = TEMP / 'identical.json'
    run('install', name, skills, identical_receipt)
    check('identical-preexisting-not-adopted', not json.loads(identical_receipt.read_text())['created'])
    run('rollback', name, skills, identical_receipt)
    check('identical-preexisting-retained', tree(skills) == baseline)
    run('install', name, skills, identical_receipt, ok=False)
    check('settled-receipt-cannot-be-reused', tree(skills) == baseline)

    other = TEMP / 'other-skills'
    other.mkdir()
    run('rollback', name, other, receipt, ok=False)
    check('receipt-wrong-target-refused', tree(other) == {})
    run('install', '../../escape', other, TEMP / 'escape.json', ok=False)
    check('unknown-or-traversal-skill-refused', not (TEMP / 'escape.json').exists() and tree(other) == {})
    run('install', name, other, other / 'inside.json', ok=False)
    check('receipt-inside-skills-refused', tree(other) == {})
    run('plan', name, HERE / 'skills', ok=False)

    # A symlink/junction in the selected leaf must not redirect writes.
    outside = TEMP / 'outside'
    outside.mkdir()
    (outside / 'user.txt').write_text('outside scope\n', encoding='utf-8')
    link = other / name
    if os.name == 'nt':
        quote = lambda s: "'" + str(s).replace("'", "''") + "'"
        p = subprocess.run(['powershell', '-NoProfile', '-Command',
            'New-Item -ItemType Junction -Path ' + quote(link) + ' -Target ' + quote(outside) + ' | Out-Null'],
            capture_output=True, text=True, timeout=15)
        check('junction-fixture-created', p.returncode == 0)
    else:
        link.symlink_to(outside, target_is_directory=True)
    baseline = tree(outside)
    run('install', name, other, TEMP / 'link.json', ok=False)
    check('leaf-link-preserves-external-files', tree(outside) == baseline and not (TEMP / 'link.json').exists())
    # No delete of the junction or outside tree is needed; preserve fixture for review.

    print(json.dumps({'passed': len(CHECKS), 'failed': 0, 'tempRoot': str(TEMP)}, ensure_ascii=False))


try:
    main()
finally:
    (TEMP / 'verification.json').write_text(json.dumps({'tempRoot': str(TEMP), 'checks': CHECKS,
        'commands': COMMANDS, 'inferenceRequests': 0, 'botContacts': 0,
        'behaviorBoundary': 'Filesystem and structure only; not six-Bot runtime or model routing'},
        ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
