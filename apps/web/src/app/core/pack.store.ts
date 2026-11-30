import { Injectable, computed, effect, signal } from '@angular/core';
import {
  evaluateLabPack,
  evaluateLoad,
  type LabPack,
  type LabPackItem,
  type OuterPackaging,
  type PerformanceLevel,
} from '@alp/domain';

export interface PackSettings {
  outer: OuterPackaging;
  performanceLevel: PerformanceLevel;
  grossKg: number | null;
  absorbentSufficient: boolean;
}

interface Persisted {
  items: LabPackItem[];
  settings: PackSettings;
}

const KEY = 'alp.pack.v1';
const DEFAULT_SETTINGS: PackSettings = {
  outer: '1H2',
  performanceLevel: 'II',
  grossKg: null,
  absorbentSufficient: false,
};

function load(): Persisted {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as Persisted;
  } catch {
    /* storage unavailable or corrupt: start empty */
  }
  return { items: [], settings: DEFAULT_SETTINGS };
}

/**
 * The lab pack being assembled. Kept on the device (localStorage) so work survives reloads and
 * poor connectivity; evaluation runs entirely in the browser using the shared domain rules.
 */
@Injectable({ providedIn: 'root' })
export class PackStore {
  private readonly initial = load();
  readonly items = signal<LabPackItem[]>(this.initial.items);
  readonly settings = signal<PackSettings>({ ...DEFAULT_SETTINGS, ...this.initial.settings });

  readonly labPack = computed(() => {
    const s = this.settings();
    const pack: LabPack = {
      outer: s.outer,
      performanceLevel: s.performanceLevel,
      absorbentSufficient: s.absorbentSufficient,
      items: this.items(),
      ...(s.grossKg !== null && { grossKg: s.grossKg }),
    };
    return this.items().length ? evaluateLabPack(pack) : null;
  });

  /** Highway segregation if these items were loaded on one vehicle (49 CFR 177.848). */
  readonly segregation = computed(() =>
    this.items().length > 1
      ? evaluateLoad(
          this.items().map((i) => ({
            id: i.id,
            name: i.name,
            hazardClass: i.hazardClass,
            packingGroup: i.packingGroup ?? null,
            physicalState: i.physicalState,
            unNumber: i.unNumber ?? null,
            tags: [
              ...(i.reactiveGroups.includes('cyanide') ? ['cyanide'] : []),
              ...(i.reactiveGroups.some((g) => g.startsWith('acid')) ? ['acid'] : []),
            ],
          })),
        )
      : null,
  );

  constructor() {
    effect(() => {
      const data: Persisted = { items: this.items(), settings: this.settings() };
      try {
        localStorage.setItem(KEY, JSON.stringify(data));
      } catch {
        /* storage full or blocked; the pack still works for this session */
      }
    });
  }

  add(item: Omit<LabPackItem, 'id'>): string {
    const id = crypto.randomUUID();
    this.items.update((list) => [...list, { ...item, id }]);
    return id;
  }

  update(id: string, patch: Partial<LabPackItem>): void {
    this.items.update((list) => list.map((i) => (i.id === id ? { ...i, ...patch, id } : i)));
  }

  remove(id: string): void {
    this.items.update((list) => list.filter((i) => i.id !== id));
  }

  clear(): void {
    this.items.set([]);
  }

  updateSettings(patch: Partial<PackSettings>): void {
    this.settings.update((s) => ({ ...s, ...patch }));
  }
}
