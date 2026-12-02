import { Injectable, computed, signal } from '@angular/core';
import { FlipbookLayout, FlipbookMode, TEXTURE_PRESET_ASSETS, TexturePreset } from '../models/emitter-layer.model';
import { parseRobloxAssetId, resolveRobloxImageUrl } from '../engine/roblox-thumbnails';

export interface LibraryAssetFlipbook {
  layout: Exclude<FlipbookLayout, 'none'>;
  /** Modo recomendado para a folha (o usuário pode trocar). */
  mode: FlipbookMode;
  fps?: number;
}

export interface LibraryAsset {
  id: string;
  name: string;
  pack: 'kenney' | 'syphodev' | 'gemini' | 'user' | 'roblox';
  category: string;
  tags: string[];
  url: string;
  robloxAssetId: string;
  /** Presente quando a textura é uma folha de animação (flipbook). */
  flipbook?: LibraryAssetFlipbook;
  /**
   * textureId que a camada recebe ao escolher o asset. Padrão: "lib:<id>".
   * Assets do pack "roblox" usam o próprio "rbxassetid://<n>" (o lab e o export já sabem lidar).
   */
  textureRef?: string;
}

/** Asset do Roblox adicionado à galeria pelo usuário (fica salvo no navegador). */
export interface SavedRobloxAsset {
  assetId: string;
  name: string;
  category: string;
  flipbook?: LibraryAssetFlipbook;
}

const ASSET_IDS_STORAGE_KEY = 'roblox-vfx-lab:asset-ids:v1';
const ROBLOX_ASSETS_STORAGE_KEY = 'roblox-vfx-lab:roblox-assets:v1';

/** textureId que a camada recebe ao escolher este asset da galeria. */
export function textureRefOf(asset: LibraryAsset): string {
  return asset.textureRef ?? `lib:${asset.id}`;
}

@Injectable({ providedIn: 'root' })
export class VfxAssetLibraryService {
  readonly assets = signal<LibraryAsset[]>([]);
  readonly loaded = signal(false);

  private readonly byId = computed(() => {
    const map = new Map<string, LibraryAsset>();
    for (const a of this.assets()) map.set(a.id, a);
    return map;
  });

  readonly categories = computed(() => {
    const set = new Set<string>();
    for (const a of this.assets()) set.add(a.category);
    return ['all', ...Array.from(set).sort()];
  });

  private idOverrides: Record<string, string> = {};
  private savedRobloxAssets: SavedRobloxAsset[] = [];

  constructor() {
    this.loadOverrides();
    this.loadRobloxAssets();
    this.fetchCatalog();
  }

  private loadRobloxAssets(): void {
    try {
      const raw = localStorage.getItem(ROBLOX_ASSETS_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      this.savedRobloxAssets = Array.isArray(parsed)
        ? parsed.filter((a) => a && parseRobloxAssetId(a.assetId))
        : [];
    } catch {
      this.savedRobloxAssets = [];
    }
  }

  private persistRobloxAssets(): void {
    try {
      localStorage.setItem(ROBLOX_ASSETS_STORAGE_KEY, JSON.stringify(this.savedRobloxAssets));
    } catch {
      // Ignore storage errors
    }
  }

  private toLibraryAsset(saved: SavedRobloxAsset): LibraryAsset {
    const ref = `rbxassetid://${saved.assetId}`;
    return {
      id: `roblox_${saved.assetId}`,
      name: saved.name,
      pack: 'roblox',
      category: saved.category,
      tags: ['roblox', saved.category, ...(saved.flipbook ? [`flipbook-${saved.flipbook.layout}`, `mode-${saved.flipbook.mode}`] : [])],
      url: '', // preenchida quando a miniatura é resolvida
      robloxAssetId: ref,
      textureRef: ref,
      ...(saved.flipbook ? { flipbook: saved.flipbook } : {}),
    };
  }

  /** Coloca os assets do Roblox na lista e resolve as miniaturas em segundo plano. */
  private mergeRobloxAssets(base: LibraryAsset[]): LibraryAsset[] {
    const withoutRoblox = base.filter((a) => a.pack !== 'roblox');
    const roblox = this.savedRobloxAssets.map((s) => this.toLibraryAsset(s));
    for (const s of this.savedRobloxAssets) {
      void resolveRobloxImageUrl(s.assetId).then((url) => {
        if (!url) return;
        this.assets.update((list) => list.map((a) => (a.id === `roblox_${s.assetId}` ? { ...a, url } : a)));
      });
    }
    return [...withoutRoblox, ...roblox];
  }

  isInGallery(textureId: string | undefined): boolean {
    const id = parseRobloxAssetId(textureId);
    return Boolean(id && this.savedRobloxAssets.some((a) => a.assetId === id));
  }

  /** Adiciona (ou atualiza) um asset do Roblox na galeria. */
  addRobloxAsset(input: { textureId: string; name: string; category: string; flipbook?: LibraryAssetFlipbook }): boolean {
    const assetId = parseRobloxAssetId(input.textureId);
    if (!assetId) return false;
    const saved: SavedRobloxAsset = {
      assetId,
      name: input.name.trim() || `Asset ${assetId}`,
      category: input.category || 'shapes',
      ...(input.flipbook ? { flipbook: input.flipbook } : {}),
    };
    this.savedRobloxAssets = [...this.savedRobloxAssets.filter((a) => a.assetId !== assetId), saved];
    this.persistRobloxAssets();
    this.assets.update((list) => this.mergeRobloxAssets(list));
    return true;
  }

  removeRobloxAsset(libraryId: string): void {
    this.savedRobloxAssets = this.savedRobloxAssets.filter((a) => `roblox_${a.assetId}` !== libraryId);
    this.persistRobloxAssets();
    this.assets.update((list) => list.filter((a) => a.id !== libraryId));
  }

  private loadOverrides(): void {
    try {
      const raw = localStorage.getItem(ASSET_IDS_STORAGE_KEY);
      if (raw) this.idOverrides = JSON.parse(raw);
    } catch {
      this.idOverrides = {};
    }
  }

  private async fetchCatalog(): Promise<void> {
    try {
      const res = await fetch('/vfx-assets/catalog.json');
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.assets)) {
        const merged = (data.assets as LibraryAsset[]).map((a) => ({
          ...a,
          robloxAssetId: this.idOverrides[a.id] ?? a.robloxAssetId ?? '',
        }));
        this.assets.set(this.mergeRobloxAssets(merged));
        this.loaded.set(true);
      }
    } catch (err) {
      console.warn('[VFX-Lab] Não foi possível carregar /vfx-assets/catalog.json:', err);
    }
  }

  getByTextureId(textureId?: string): LibraryAsset | null {
    if (!textureId || !textureId.startsWith('lib:')) return null;
    return this.byId().get(textureId.slice(4)) ?? null;
  }

  getUrlForTextureId(textureId?: string): string | null {
    return this.getByTextureId(textureId)?.url ?? null;
  }

  setRobloxAssetId(assetId: string, rbxId: string): void {
    const trimmed = rbxId.trim();
    this.idOverrides[assetId] = trimmed;
    try {
      localStorage.setItem(ASSET_IDS_STORAGE_KEY, JSON.stringify(this.idOverrides));
    } catch {
      // Ignore storage errors
    }
    this.assets.update((list) =>
      list.map((a) => (a.id === assetId ? { ...a, robloxAssetId: trimmed } : a))
    );
  }

  /** Mapa "lib:<id>" -> ID do Roblox, no formato que o exportador .rbxmx aceita (textureAssetIds). */
  textureAssetIdMap(): Record<string, string> {
    const map: Record<string, string> = {};
    for (const a of this.assets()) {
      // assets do pack roblox já são exportados pelo próprio rbxassetid
      if (a.pack !== 'roblox' && a.robloxAssetId?.trim()) map[`lib:${a.id}`] = a.robloxAssetId.trim();
    }
    return map;
  }

  resolveExportTextureUrl(textureId: string | undefined, fallbackPreset: TexturePreset): string {
    const lib = this.getByTextureId(textureId);
    if (lib) {
      if (lib.robloxAssetId) return lib.robloxAssetId;
      return TEXTURE_PRESET_ASSETS[fallbackPreset]?.rbxAsset ?? 'rbxasset://textures/particles/sparkles_main.dds';
    }
    if (textureId && textureId.trim() && !textureId.startsWith('custom:')) {
      return textureId.trim();
    }
    return TEXTURE_PRESET_ASSETS[fallbackPreset]?.rbxAsset ?? 'rbxasset://textures/particles/sparkles_main.dds';
  }
}
