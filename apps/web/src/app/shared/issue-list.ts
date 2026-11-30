import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { Certainty, Finding, Issue, Severity } from '@alp/domain';

const SEVERITY: Record<Severity, { label: string; icon: string; rank: number }> = {
  stop: { label: 'STOP', icon: '⛔', rank: 0 },
  violation: { label: 'Not allowed', icon: '✖', rank: 1 },
  warning: { label: 'Caution', icon: '⚠', rank: 2 },
  info: { label: 'Note', icon: 'ℹ', rank: 3 },
};

/** Issues ordered by severity. Each has a text label and icon, so color is never the only cue. */
@Component({
  selector: 'alp-issue-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (issue of sorted(); track $index) {
      <div
        class="sev sev-{{ issue.severity }}"
        [attr.role]="issue.severity === 'stop' ? 'alert' : null"
      >
        <strong
          ><span aria-hidden="true">{{ meta[issue.severity].icon }}</span>
          {{ meta[issue.severity].label }}:</strong
        >
        {{ issue.message }}
        @if (issue.citation) {
          <div class="cite">{{ issue.citation }}</div>
        }
      </div>
    }
  `,
})
export class IssueList {
  readonly issues = input.required<Issue[]>();
  readonly meta = SEVERITY;
  readonly sorted = computed(() =>
    [...this.issues()].sort((a, b) => SEVERITY[a.severity].rank - SEVERITY[b.severity].rank),
  );
}

const CERTAINTY: Record<Certainty, { label: string; css: string }> = {
  meets: { label: 'Meets', css: 'sev-violation' },
  possible: { label: 'Possible', css: 'sev-warning' },
  'not-met': { label: 'Not met', css: 'sev-ok' },
  unknown: { label: 'Unknown', css: 'sev-info' },
};

@Component({
  selector: 'alp-finding-table',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="table-wrap">
      <table>
        <caption class="visually-hidden">
          {{
            caption()
          }}
        </caption>
        <thead>
          <tr>
            <th scope="col">Code</th>
            <th scope="col">Result</th>
            <th scope="col">Basis</th>
          </tr>
        </thead>
        <tbody>
          @for (f of findings(); track f.code) {
            <tr>
              <th scope="row">
                {{ f.code }}
                <div class="hint">{{ f.title }}</div>
              </th>
              <td>
                <span class="badge sev {{ certainty[f.certainty].css }}">{{
                  certainty[f.certainty].label
                }}</span>
              </td>
              <td>
                {{ f.basis }}
                <div class="cite">{{ f.citation }}</div>
              </td>
            </tr>
          }
        </tbody>
      </table>
    </div>
  `,
  styles: `
    .badge.sev {
      border-left-width: 1px;
      margin: 0;
      padding: 0.125rem 0.5rem;
      white-space: nowrap;
    }
  `,
})
export class FindingTable {
  readonly findings = input.required<Finding[]>();
  readonly caption = input('Findings');
  readonly certainty = CERTAINTY;
}
