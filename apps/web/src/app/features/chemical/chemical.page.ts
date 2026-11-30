import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { REACTIVE_GROUPS, cToF, type Assessment, type HmtEntry } from '@alp/domain';
import { ApiError, ApiService } from '../../core/api.service';
import { PackStore } from '../../core/pack.store';
import { FindingTable, IssueList } from '../../shared/issue-list';
import { HmtTable } from '../../shared/hmt-table';

@Component({
  selector: 'alp-chemical-page',
  imports: [RouterLink, IssueList, FindingTable, HmtTable],
  templateUrl: './chemical.page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    .facts {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: 0.25rem 1rem;
      margin: 0;
    }
    .facts dt {
      font-weight: 600;
    }
    .facts dd {
      margin: 0;
    }
    .pictos {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      padding: 0;
      list-style: none;
    }
  `,
})
export class ChemicalPage {
  private readonly api = inject(ApiService);
  private readonly pack = inject(PackStore);

  /** Route parameter (component input binding). */
  readonly cid = input.required<string>();
  readonly assessment = signal<Assessment | null>(null);
  readonly error = signal<string | null>(null);
  readonly added = signal<string | null>(null);
  readonly groups = REACTIVE_GROUPS;
  readonly cToF = cToF;

  readonly byId = computed(
    () =>
      this.assessment()
        ?.dot.descriptions.filter((d) => d.matchedBy === 'id')
        .map((d) => d.entry) ?? [],
  );
  readonly byName = computed(
    () =>
      this.assessment()
        ?.dot.descriptions.filter((d) => d.matchedBy === 'name')
        .map((d) => d.entry) ?? [],
  );
  readonly hasRcra = computed(() => {
    const a = this.assessment();
    return !!a && (a.rcra.listed.length > 0 || a.rcra.toxicity.length > 0);
  });

  constructor() {
    effect(() => {
      const cid = Number(this.cid());
      this.assessment.set(null);
      this.error.set(null);
      if (!Number.isInteger(cid) || cid <= 0) {
        this.error.set('Invalid compound id.');
        return;
      }
      this.api.assessment(cid).subscribe({
        next: (a) => this.assessment.set(a),
        error: (e: unknown) =>
          this.error.set(e instanceof ApiError ? e.message : 'Could not load the assessment.'),
      });
    });
  }

  addToPack(entry: HmtEntry) {
    const a = this.assessment()!;
    const description = a.dot.descriptions.find((d) => d.entry === entry);
    this.pack.add({
      name: a.profile.name,
      hazardClass: entry.hazardClass,
      packingGroup: entry.packingGroup,
      physicalState: /solid/i.test(entry.description) ? 'solid' : 'liquid',
      inner: { material: 'glass', capacityL: 1 },
      reactiveGroups: [...a.reactiveGroups],
      poisonInhalationHazard: description?.inhalationHazard.pih ?? false,
      unNumber: entry.id,
    });
    this.added.set(
      `${a.profile.name} (${entry.id}, PG ${entry.packingGroup ?? '—'}) added to the lab pack.`,
    );
  }
}
