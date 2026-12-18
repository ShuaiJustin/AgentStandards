const fs = require("fs");
const path = require("path");

function repoRoot() {
  let dir = process.cwd();
  for (let i = 0; i < 8; i++) {
    if (fs.existsSync(path.join(dir, ".agents", "skills-optional", "manifest.json"))) return dir;
    if (
      (fs.existsSync(path.join(dir, "AGENTS.md")) || fs.existsSync(path.join(dir, "CLAUDE.md"))) &&
      fs.existsSync(path.join(dir, ".agents"))
    ) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return process.cwd();
}

function cpDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, ent.name);
    const d = path.join(dst, ent.name);
    if (ent.isDirectory()) cpDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

function rmrf(p) {
  if (fs.existsSync(p)) fs.rmSync(p, { recursive: true, force: true });
}

function loadManifest(root) {
  const p = path.join(root, ".agents", "skills-optional", "manifest.json");
  if (!fs.existsSync(p)) {
    console.error("missing .agents/skills-optional/manifest.json under", root);
    process.exit(1);
  }
  return JSON.parse(fs.readFileSync(p, "utf8"));
}

function skillDirsForPack(root, packName, pack) {
  const base = path.join(root, ".agents", "skills-optional", pack.path || packName);
  const names = pack.skills || [];
  return names.map((name) => {
    const direct = path.join(base, name);
    if (fs.existsSync(direct) && fs.existsSync(path.join(direct, "SKILL.md"))) {
      return { name, src: direct };
    }
    return { name, src: direct };
  });
}

function enablePack(root, packName, pack) {
  const skills = skillDirsForPack(root, packName, pack);
  const agentsSkills = path.join(root, ".agents", "skills");
  const claudeSkills = path.join(root, ".claude", "skills");
  const hasClaude = fs.existsSync(path.join(root, ".claude"));
  // Grok loads skills from .agents/skills (no separate .grok/skills mirror).
  let n = 0;
  for (const { name, src } of skills) {
    if (!fs.existsSync(path.join(src, "SKILL.md"))) {
      console.error("skip missing skill", packName, name, src);
      continue;
    }
    const dstA = path.join(agentsSkills, name);
    rmrf(dstA);
    cpDir(src, dstA);
    if (hasClaude) {
      fs.mkdirSync(claudeSkills, { recursive: true });
      const dstC = path.join(claudeSkills, name);
      rmrf(dstC);
      cpDir(src, dstC);
    }
    if (fs.existsSync(path.join(root, '.workbuddy/skills'))) {
      const text = fs.readFileSync(path.join(dstA, 'SKILL.md'), 'utf8').replace(/^\uFEFF/, '');
      const front = text.match(/^---\r?\n[\s\S]*?\r?\n---/);
      if (!front) throw new Error(`missing skill frontmatter: ${name}`);
      const dstW = path.join(root, '.workbuddy/skills', name);
      fs.mkdirSync(dstW, {recursive:true});
      fs.writeFileSync(path.join(dstW, 'SKILL.md'), front[0] + `\n\n# WorkBuddy skill adapter\n\nRead and follow \`../../../.agents/skills/${name}/SKILL.md\` completely. Resolve scripts, references, assets, and relative paths from that canonical skill directory.\n`, 'utf8');
    }
    console.log("enabled", name, "from pack", packName);
    n += 1;
  }
  if (packName === "graphify") {
    const ensure = path.join(root, ".agents", "skills-optional", "graphify", "scripts", "ensure-graphify.cjs");
    if (fs.existsSync(ensure)) {
      console.log("running graphify runtime ensure...");
      const result = require("child_process").spawnSync(process.execPath, [ensure], {
        cwd: root,
        encoding: "utf8",
        windowsHide: true,
        stdio: "inherit",
      });
      if (result.status !== 0) {
        console.warn("graphify ensure failed (skill files are enabled; install Python deps later)");
      }
    }
  }
  const markerDir = path.join(root, ".agents", "skills-optional", ".enabled");
  fs.mkdirSync(markerDir, { recursive: true });
  fs.writeFileSync(
    path.join(markerDir, packName + ".json"),
    JSON.stringify(
      { pack: packName, enabledAt: new Date().toISOString(), skills: skills.map((s) => s.name) },
      null,
      2
    )
  );
  return n;
}

function disablePack(root, packName, pack) {
  const skills = skillDirsForPack(root, packName, pack);
  let n = 0;
  for (const { name } of skills) {
    for (const base of [path.join(root, ".agents", "skills"), path.join(root, ".claude", "skills"), path.join(root, '.workbuddy', 'skills')]) {
      const p = path.join(base, name);
      if (fs.existsSync(p)) {
        rmrf(p);
        console.log("removed", p);
        n += 1;
      }
    }
  }
  const marker = path.join(root, ".agents", "skills-optional", ".enabled", packName + ".json");
  if (fs.existsSync(marker)) fs.unlinkSync(marker);
  return n;
}

function main() {
  const args = process.argv.slice(2);
  const root = repoRoot();
  const manifest = loadManifest(root);
  const packs = manifest.packs || {};

  if (args.includes("--list") || args.length === 0) {
    console.log("root:", root);
    console.log("default_enabled:", manifest.default_enabled);
    for (const [name, pack] of Object.entries(packs)) {
      const marker = path.join(root, ".agents", "skills-optional", ".enabled", name + ".json");
      console.log(
        "-",
        name,
        "skills=" + (pack.skills || []).join(","),
        fs.existsSync(marker) ? "[ENABLED]" : "[off]"
      );
    }
    if (manifest.not_included) {
      console.log("not included:", manifest.not_included.join(" | "));
    }
    return;
  }

  const packIdx = args.indexOf("--pack");
  const disableIdx = args.indexOf("--disable");
  if (disableIdx >= 0) {
    const name = args[disableIdx + 1];
    if (!name || !packs[name]) {
      console.error("unknown pack", name);
      process.exit(1);
    }
    disablePack(root, name, packs[name]);
    return;
  }
  if (packIdx >= 0) {
    const name = args[packIdx + 1];
    if (name === "all") {
      for (const [n, p] of Object.entries(packs)) enablePack(root, n, p);
      return;
    }
    if (!name || !packs[name]) {
      console.error("unknown pack", name, "use --list");
      process.exit(1);
    }
    enablePack(root, name, packs[name]);
    return;
  }

  console.log("Usage:");
  console.log("  node .agents/scripts/enable-optional-skills.cjs --list");
  console.log("  node .agents/scripts/enable-optional-skills.cjs --pack anthropic|hallmark|graphify|all");
  console.log("  node .agents/scripts/enable-optional-skills.cjs --disable anthropic");
}

main();
