import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import type { HmtEntry } from '@alp/domain';

/** 49 CFR 172.101 entries in the regulation's own column order and terms. */
@Component({
  selector: 'alp-hmt-table',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="table-wrap">
      <table>
        <caption class="visually-hidden">
          Hazardous Materials Table entries
        </caption>
        <thead>
          <tr>
            <th scope="col">ID</th>
            <th scope="col">Description (proper shipping name in bold)</th>
            <th scope="col">Class</th>
            <th scope="col">PG</th>
            <th scope="col">Labels</th>
            <th scope="col">Packaging §173</th>
            @if (selectable()) {
              <th scope="col"><span class="visually-hidden">Actions</span></th>
            }
          </tr>
        </thead>
        <tbody>
          @for (e of entries(); track $index) {
            <tr>
              <td>{{ e.id }}</td>
              <td>
                <strong>{{ e.properShippingName }}</strong>
                @if (e.description !== e.properShippingName) {
                  <div class="hint">{{ e.description }}</div>
                }
                @if (e.symbols.includes('G')) {
                  <div class="hint">Technical name required (symbol G)</div>
                }
              </td>
              <td>{{ e.hazardClass }}</td>
              <td>{{ e.packingGroup ?? '—' }}</td>
              <td>{{ e.labelCodes.join(', ') }}</td>
              <td>
                <span class="hint">Exc.</span> {{ e.packaging.exceptions || '—' }}<br />
                <span class="hint">Non-bulk</span> {{ e.packaging.nonBulk || '—' }}
              </td>
              @if (selectable()) {
                <td>
                  <button class="btn secondary" type="button" (click)="selected.emit(e)">
                    Add<span class="visually-hidden">
                      {{ e.id }} {{ e.properShippingName }} PG {{ e.packingGroup }}</span
                    >
                    to pack
                  </button>
                </td>
              }
            </tr>
          }
        </tbody>
      </table>
    </div>
  `,
})
export class HmtTable {
  readonly entries = input.required<HmtEntry[]>();
  readonly selectable = input(false);
  readonly selected = output<HmtEntry>();
}
