import { Injectable, computed, signal } from '@angular/core';
import { FlipbookLayout, FlipbookMode, TEXTURE_PRESET_ASSETS, TexturePreset } from '../models/emitter-layer.model';

export interface LibraryAssetFlipbook {
  layout: Exclude<FlipbookLayout, 'none'>;
  /** Modo recomendado para a folha (o usuário pode trocar). */
  mode: FlipbookMode;
  fps?: number;
}

export interface LibraryAsset {
  id: string;
  name: string;
  pack: 'kenney' | 'syphodev' | 'gemini' | 'user';
  category: string;
  tags: string[];
  url: string;
  robloxAssetId: string;
  /** Presente quando a textura é uma folha de animação (flipbook). */
  flipbook?: LibraryAssetFlipbook;
}

const ASSET_IDS_STORAGE_KEY = 'roblox-vfx-lab:asset-ids:v1';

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

  constructor() {
    this.loadOverrides();
    this.fetchCatalog();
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
        this.assets.set(merged);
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
      if (a.robloxAssetId?.trim()) map[`lib:${a.id}`] = a.robloxAssetId.trim();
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
