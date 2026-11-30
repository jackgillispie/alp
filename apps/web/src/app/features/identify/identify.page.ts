import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import type { HmtEntry } from '@alp/domain';
import { debounceTime, distinctUntilChanged, filter, of, switchMap, catchError } from 'rxjs';
import { ApiError, ApiService, type IdentifyResult } from '../../core/api.service';
import { PackStore } from '../../core/pack.store';
import { HmtTable } from '../../shared/hmt-table';
import { PhotoIdentify } from './photo-identify';

@Component({
  selector: 'alp-identify-page',
  imports: [ReactiveFormsModule, RouterLink, HmtTable, PhotoIdentify],
  templateUrl: './identify.page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IdentifyPage {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private readonly pack = inject(PackStore);

  readonly mode = signal<'search' | 'photo'>('search');
  readonly query = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.maxLength(200)],
  });
  readonly suggestions = signal<string[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly result = signal<IdentifyResult | null>(null);
  readonly added = signal<string | null>(null);

  constructor() {
    this.query.valueChanges
      .pipe(
        debounceTime(250),
        distinctUntilChanged(),
        filter((q) => q.trim().length >= 3 && !/^[\d-]+$/.test(q.trim())),
        switchMap((q) => this.api.autocomplete(q).pipe(catchError(() => of([])))),
        takeUntilDestroyed(inject(DestroyRef)),
      )
      .subscribe((s) => this.suggestions.set(s));
  }

  onSubmit(event: Event) {
    event.preventDefault();
    this.search();
  }

  search(q = this.query.value) {
    const value = q.trim();
    if (!value) {
      this.query.markAsTouched();
      return;
    }
    this.query.setValue(value, { emitEvent: false });
    this.mode.set('search');
    this.loading.set(true);
    this.error.set(null);
    this.result.set(null);
    this.api.identify(value).subscribe({
      next: (r) => {
        this.loading.set(false);
        // A single unambiguous compound goes straight to its assessment.
        if (r.candidates.length === 1 && r.hmt.length === 0 && !r.listed) {
          void this.router.navigate(['/chemical', r.candidates[0]!.cid]);
          return;
        }
        this.result.set(r);
      },
      error: (e: unknown) => {
        this.loading.set(false);
        this.error.set(e instanceof ApiError ? e.message : 'Search failed.');
      },
    });
  }

  addToPack(e: HmtEntry) {
    this.pack.add({
      name: e.properShippingName,
      hazardClass: e.hazardClass,
      packingGroup: e.packingGroup,
      physicalState: /solid/i.test(e.description) ? 'solid' : 'liquid',
      inner: { material: 'plastic', capacityL: 1 },
      reactiveGroups: [],
      unNumber: e.id,
    });
    this.added.set(
      `${e.id} ${e.properShippingName} added to the lab pack. Set its container and reactive groups on the Lab pack page.`,
    );
  }
}
