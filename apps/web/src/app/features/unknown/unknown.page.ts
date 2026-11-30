import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  REACTIVE_GROUPS,
  buildTestPlan,
  interpretResults,
  type Condition,
  type FieldResults,
  type Interpretation,
  type Observations,
  type Suspicion,
  type TestPlan,
} from '@alp/domain';
import { PackStore } from '../../core/pack.store';
import { FindingTable, IssueList } from '../../shared/issue-list';

const CONDITIONS: [Condition, string][] = [
  ['bulging', 'Bulging or deformed'],
  ['leaking', 'Leaking'],
  ['fuming', 'Fuming'],
  ['crystals-at-closure', 'Crystals at cap or closure'],
  ['corroded-closure', 'Corroded or stuck closure'],
  ['warm-to-touch', 'Warm to the touch'],
  ['stratified', 'Layers / separated phases'],
  ['discolored', 'Discolored contents'],
  ['dried-out', 'Contents dried out'],
  ['past-expiration', 'Past expiration date'],
  ['unknown-age', 'Unknown age'],
];

const SUSPICIONS: [Suspicion, string][] = [
  ['peroxide-former', 'Peroxide former (ethers, THF, dioxane…)'],
  ['explosive', 'Explosive / shock sensitive (picric acid, azides…)'],
  ['pyrophoric', 'Pyrophoric'],
  ['water-reactive', 'Water reactive'],
  ['oxidizer', 'Oxidizer'],
  ['radioactive', 'Radioactive'],
  ['infectious', 'Infectious / biological'],
  ['compressed-gas', 'Compressed gas'],
  ['pcb', 'PCB oil'],
  ['mercury', 'Mercury'],
  ['asbestos', 'Asbestos'],
  ['cyanide-or-sulfide', 'Cyanide or sulfide'],
];

const checks = <T extends string>(fb: FormBuilder, options: [T, string][]) =>
  fb.nonNullable.group(Object.fromEntries(options.map(([k]) => [k, false])) as Record<T, boolean>);

const picked = <T extends string>(v: Partial<Record<T, boolean>>) =>
  (Object.entries(v) as [T, boolean][]).filter(([, on]) => on).map(([k]) => k);

@Component({
  selector: 'alp-unknown-page',
  imports: [ReactiveFormsModule, RouterLink, IssueList, FindingTable],
  templateUrl: './unknown.page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    .steps > li {
      margin-bottom: 1rem;
    }
    .steps h3 {
      margin: 0 0 0.25rem;
    }
    .row {
      display: grid;
      gap: 0 1rem;
      grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
    }
  `,
})
export class UnknownPage {
  private readonly fb = inject(FormBuilder);
  private readonly pack = inject(PackStore);
  private readonly planHeading = viewChild<ElementRef<HTMLElement>>('planHeading');
  private readonly resultHeading = viewChild<ElementRef<HTMLElement>>('resultHeading');

  readonly conditionOptions = CONDITIONS;
  readonly suspicionOptions = SUSPICIONS;
  readonly groups = REACTIVE_GROUPS;

  readonly observations = this.fb.nonNullable.group({
    containerType: this.fb.nonNullable.control<Observations['containerType'] | ''>(''),
    physicalState:
      this.fb.nonNullable.control<NonNullable<Observations['physicalState']>>('unknown'),
    label: this.fb.nonNullable.control<NonNullable<Observations['label']>>('none'),
    radiationAboveBackground: false,
    conditions: checks(this.fb, CONDITIONS),
    suspected: checks(this.fb, SUSPICIONS),
    notes: '',
  });

  readonly results = this.fb.nonNullable.group({
    physicalState: this.fb.nonNullable.control<FieldResults['physicalState']>('liquid'),
    waterReaction: this.fb.nonNullable.control<FieldResults['waterReaction'] | ''>(''),
    waterSolubility: this.fb.nonNullable.control<FieldResults['waterSolubility'] | ''>(''),
    pH: this.fb.control<number | null>(null),
    oxidizer: this.fb.nonNullable.control<'' | 'yes' | 'no'>(''),
    peroxidePpm: this.fb.control<number | null>(null),
    ignites: this.fb.nonNullable.control<'' | 'yes' | 'no'>(''),
    flashPointC: this.fb.control<number | null>(null),
    cyanide: this.fb.nonNullable.control<'' | 'yes' | 'no'>(''),
    sulfide: this.fb.nonNullable.control<'' | 'yes' | 'no'>(''),
    halogen: this.fb.nonNullable.control<'' | 'yes' | 'no'>(''),
    pcb: this.fb.nonNullable.control<'' | 'yes' | 'no'>(''),
  });

  readonly plan = signal<TestPlan | null>(null);
  readonly interpretation = signal<Interpretation | null>(null);
  readonly added = signal(false);

  buildPlan() {
    const v = this.observations.getRawValue();
    const obs: Observations = {
      physicalState: v.physicalState,
      label: v.label,
      radiationAboveBackground: v.radiationAboveBackground,
      conditions: picked(v.conditions),
      suspected: picked(v.suspected),
      notes: v.notes,
      ...(v.containerType && { containerType: v.containerType }),
    };
    this.plan.set(buildTestPlan(obs));
    this.interpretation.set(null);
    if (
      v.physicalState === 'solid' ||
      v.physicalState === 'liquid' ||
      v.physicalState === 'sludge'
    ) {
      this.results.controls.physicalState.setValue(v.physicalState);
    }
    // Move focus to the result so screen reader and keyboard users land on it.
    queueMicrotask(() => this.planHeading()?.nativeElement.focus());
  }

  interpret() {
    const v = this.results.getRawValue();
    const yn = (x: '' | 'yes' | 'no') => (x === '' ? undefined : x === 'yes');
    const r: FieldResults = { physicalState: v.physicalState };
    if (v.waterReaction) r.waterReaction = v.waterReaction;
    if (v.waterSolubility) r.waterSolubility = v.waterSolubility;
    if (v.pH !== null) r.pH = v.pH;
    if (v.peroxidePpm !== null) r.peroxidePpm = v.peroxidePpm;
    if (v.flashPointC !== null) r.flashPointC = v.flashPointC;
    for (const k of ['oxidizer', 'ignites', 'cyanide', 'sulfide', 'halogen', 'pcb'] as const) {
      const b = yn(v[k]);
      if (b !== undefined) r[k] = b;
    }
    this.interpretation.set(interpretResults(r));
    this.added.set(false);
    queueMicrotask(() => this.resultHeading()?.nativeElement.focus());
  }

  addToPack() {
    const i = this.interpretation();
    if (!i) return;
    const candidate = i.dotCandidates[0];
    const v = this.results.getRawValue();
    this.pack.add({
      name: `Unknown (${i.categories.join(', ')})`,
      hazardClass: candidate?.hazardClass ?? '9',
      packingGroup: null,
      physicalState: v.physicalState === 'solid' ? 'solid' : 'liquid',
      inner: { material: 'plastic', capacityL: 1 },
      reactiveGroups: i.reactiveGroups,
      unNumber: candidate?.id ?? null,
    });
    this.added.set(true);
  }
}
