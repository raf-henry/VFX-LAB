import fs from 'node:fs/promises';
import path from 'node:path';

const KENNEY_DIR = 'C:\\Users\\User\\Documents\\Obsidian Vault\\Biblioteca\\VFX\\kenney_particle-pack\\PNG (Transparent)';
const SYPHO_SPRITES_DIR = 'C:\\Users\\User\\Documents\\Obsidian Vault\\Biblioteca\\VFX\\SyphoDev VFX Texture Pack\\sprites';
const OUT_DIR = path.resolve('roblox-vfx-frontend', 'public', 'vfx-assets');

const KENNEY_KEEP = [
  'circle_01.png', 'circle_02.png', 'circle_04.png', 'circle_05.png',
  'dirt_01.png', 'dirt_02.png',
  'fire_01.png', 'fire_02.png',
  'flame_01.png', 'flame_02.png', 'flame_04.png',
  'flare_01.png',
  'light_01.png', 'light_02.png', 'light_03.png',
  'magic_01.png', 'magic_03.png', 'magic_05.png',
  'muzzle_01.png', 'muzzle_04.png',
  'scorch_01.png', 'scorch_03.png',
  'scratch_01.png',
  'slash_01.png', 'slash_02.png', 'slash_03.png',
  'smoke_01.png', 'smoke_04.png', 'smoke_07.png',
  'spark_01.png', 'spark_04.png', 'spark_06.png',
  'star_01.png', 'star_04.png', 'star_07.png',
  'trace_01.png', 'trace_05.png',
  'twirl_01.png', 'twirl_02.png',
];

function inferKenneyCategory(filename) {
  const prefix = filename.split('_')[0];
  const map = {
    circle: 'rings',
    dirt: 'smoke',
    fire: 'elements',
    flame: 'elements',
    flare: 'flares',
    light: 'flares',
    magic: 'sigils',
    muzzle: 'impacts',
    scorch: 'cracks',
    scratch: 'slashes',
    slash: 'slashes',
    smoke: 'smoke',
    spark: 'specks',
    star: 'stars',
    trace: 'slashes',
    twirl: 'swirls',
  };
  return map[prefix] || 'shapes';
}

function inferTags(name, category, pack) {
  const tags = [pack, category];
  const lower = name.toLowerCase();
  if (lower.includes('cel')) tags.push('anime', 'cel', 'sharp');
  if (lower.includes('glow') || lower.includes('light') || lower.includes('flare')) tags.push('glow', 'soft');
  if (lower.includes('ink')) tags.push('ink', 'stylized', 'dark');
  if (lower.includes('soft') || lower.includes('smoke') || lower.includes('cloud')) tags.push('soft', 'organic');
  if (lower.includes('spark') || lower.includes('bolt') || lower.includes('shard')) tags.push('sharp', 'directional');
  if (lower.includes('ring') || lower.includes('circle') || lower.includes('vortex') || lower.includes('swirl')) tags.push('radial');
  return [...new Set(tags)];
}

async function main() {
  const kenneyOut = path.join(OUT_DIR, 'kenney');
  const syphoOut = path.join(OUT_DIR, 'syphodev');
  await fs.mkdir(kenneyOut, { recursive: true });
  await fs.mkdir(syphoOut, { recursive: true });

  const catalog = [];

  // 1. Curated Kenney sprites
  const kenneyFiles = await fs.readdir(KENNEY_DIR);
  for (const file of KENNEY_KEEP) {
    if (!kenneyFiles.includes(file)) continue;
    const src = path.join(KENNEY_DIR, file);
    const dest = path.join(kenneyOut, file);
    await fs.copyFile(src, dest);
    const stem = file.replace(/\.png$/i, '');
    const category = inferKenneyCategory(file);
    catalog.push({
      id: `kenney_${stem}`,
      name: `Kenney ${stem}`,
      pack: 'kenney',
      category,
      tags: inferTags(stem, category, 'kenney'),
      url: `/vfx-assets/kenney/${file}`,
      robloxAssetId: '',
    });
  }

  // 2. Curated SyphoDev sprites (pick up to 6 diverse styles per category)
  const categories = (await fs.readdir(SYPHO_SPRITES_DIR, { withFileTypes: true }))
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();

  for (const cat of categories) {
    const catDir = path.join(SYPHO_SPRITES_DIR, cat);
    const files = (await fs.readdir(catDir)).filter((f) => f.toLowerCase().endsWith('.png')).sort();

    // Group by prefix (e.g., bolt_cel, bolt_glow, ring_cel, ring_ink) to get maximum visual variety!
    const byPrefix = new Map();
    for (const f of files) {
      const m = f.match(/^(.+?)_\d+\.png$/i);
      const prefix = m ? m[1] : f;
      if (!byPrefix.has(prefix)) byPrefix.set(prefix, []);
      byPrefix.get(prefix).push(f);
    }

    const picked = [];
    // Round-robin pick 1 from each distinct style prefix until we have up to 7 per category
    let round = 0;
    while (picked.length < 7 && round < 4) {
      let added = false;
      for (const list of byPrefix.values()) {
        if (picked.length >= 7) break;
        if (list[round]) {
          picked.push(list[round]);
          added = true;
        }
      }
      if (!added) break;
      round++;
    }

    const catOutDir = path.join(syphoOut, cat);
    await fs.mkdir(catOutDir, { recursive: true });

    for (const file of picked) {
      await fs.copyFile(path.join(catDir, file), path.join(catOutDir, file));
      const stem = file.replace(/\.png$/i, '');
      catalog.push({
        id: `sypho_${cat}_${stem}`,
        name: `${cat}: ${stem}`,
        pack: 'syphodev',
        category: cat,
        tags: inferTags(stem, cat, 'syphodev'),
        url: `/vfx-assets/syphodev/${cat}/${file}`,
        robloxAssetId: '',
      });
    }
  }

  const catalogPath = path.join(OUT_DIR, 'catalog.json');
  await fs.writeFile(catalogPath, JSON.stringify({ version: 1, count: catalog.length, assets: catalog }, null, 2), 'utf-8');
  console.log(`Biblioteca importada com sucesso: ${catalog.length} assets em ${OUT_DIR}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
