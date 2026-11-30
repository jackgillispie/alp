import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  LAB_PACK_CLASSES,
  OUTER_PACKAGINGS,
  REACTIVE_GROUPS,
  suggestReactiveGroups,
  type LabPackItem,
  type OuterPackaging,
  type PerformanceLevel,
  type ReactiveGroup,
} from '@alp/domain';
import { PackStore } from '../../core/pack.store';
import { IssueList } from '../../shared/issue-list';

@Component({
  selector: 'alp-packing-page',
  imports: [ReactiveFormsModule, RouterLink, IssueList],
  templateUrl: './packing.page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    .row {
      display: grid;
      gap: 0 1rem;
      grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
    }
    .item-groups {
      display: flex;
      flex-wrap: wrap;
      gap: 0.25rem;
    }
  `,
})
export class PackingPage {
  private readonly fb = inject(FormBuilder);
  readonly store = inject(PackStore);

  readonly classes = LAB_PACK_CLASSES;
  readonly outers = Object.entries(OUTER_PACKAGINGS) as [OuterPackaging, { label: string }][];
  readonly groupOptions = Object.entries(REACTIVE_GROUPS) as [ReactiveGroup, string][];
  readonly editing = signal<string | null>(null);
  readonly announce = signal('');

  readonly form = this.fb.nonNullable.group({
    name: ['', [Validators.required, Validators.maxLength(200)]],
    hazardClass: ['3', Validators.required],
    packingGroup: this.fb.nonNullable.control<'' | 'I' | 'II' | 'III'>(''),
    physicalState: this.fb.nonNullable.control<'liquid' | 'solid'>('liquid'),
    material: this.fb.nonNullable.control<'glass' | 'metal' | 'plastic'>('glass'),
    capacityL: [1, [Validators.required, Validators.min(0.001), Validators.max(1000)]],
    poisonInhalationHazard: false,
    groups: this.fb.nonNullable.group(
      Object.fromEntries(Object.keys(REACTIVE_GROUPS).map((g) => [g, false])) as Record<
        ReactiveGroup,
        boolean
      >,
    ),
  });

  suggest() {
    const v = this.form.getRawValue();
    const groups = suggestReactiveGroups({
      name: v.name,
      hazardClass: v.hazardClass,
      physicalState: v.physicalState,
    });
    for (const g of groups) this.form.controls.groups.controls[g].setValue(true);
    this.announce.set(
      groups.length
        ? `Suggested: ${groups.map((g) => REACTIVE_GROUPS[g]).join(', ')}.`
        : 'No groups suggested from the name and class.',
    );
  }

  edit(item: LabPackItem) {
    this.editing.set(item.id);
    this.form.setValue({
      name: item.name,
      hazardClass: item.hazardClass,
      packingGroup: item.packingGroup ?? '',
      physicalState: item.physicalState,
      material: item.inner.material,
      capacityL: item.inner.capacityL,
      poisonInhalationHazard: item.poisonInhalationHazard ?? false,
      groups: Object.fromEntries(
        Object.keys(REACTIVE_GROUPS).map((g) => [
          g,
          item.reactiveGroups.includes(g as ReactiveGroup),
        ]),
      ) as Record<ReactiveGroup, boolean>,
    });
    document.getElementById('item-name')?.focus();
  }

  save() {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.getRawValue();
    const item = {
      name: v.name.trim(),
      hazardClass: v.hazardClass,
      packingGroup: v.packingGroup || null,
      physicalState: v.physicalState,
      inner: { material: v.material, capacityL: v.capacityL },
      reactiveGroups: (Object.entries(v.groups) as [ReactiveGroup, boolean][])
        .filter(([, on]) => on)
        .map(([g]) => g),
      poisonInhalationHazard: v.poisonInhalationHazard,
    };
    const id = this.editing();
    if (id) this.store.update(id, item);
    else this.store.add({ ...item, unNumber: null });
    this.announce.set(`${item.name} ${id ? 'updated' : 'added'}.`);
    this.cancel();
  }

  cancel() {
    this.editing.set(null);
    this.form.reset();
  }

  remove(item: LabPackItem) {
    this.store.remove(item.id);
    this.announce.set(`${item.name} removed.`);
  }

  setOuter(value: string) {
    this.store.updateSettings({ outer: value as OuterPackaging });
  }
  setLevel(value: string) {
    this.store.updateSettings({ performanceLevel: value as PerformanceLevel });
  }
  setGross(value: string) {
    const n = Number(value);
    this.store.updateSettings({ grossKg: value === '' || Number.isNaN(n) ? null : n });
  }
  setAbsorbent(checked: boolean) {
    this.store.updateSettings({ absorbentSufficient: checked });
  }

  groupLabel(g: ReactiveGroup) {
    return REACTIVE_GROUPS[g];
  }
}
