import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { DISCLAIMER } from '@alp/domain';
import { catchError, of } from 'rxjs';
import { ApiService } from '../../core/api.service';

@Component({
  selector: 'alp-sources-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h1>Sources and limitations</h1>

    <section class="card" aria-labelledby="limits-h">
      <h2 id="limits-h">Limitations</h2>
      <p>{{ disclaimer }}</p>
      <ul>
        <li>
          RCRA results cover P/U listings (40 CFR 261.33), the toxicity characteristic list (261.24)
          and characteristic screening (261.21–261.23). F- and K-listings depend on the generating
          process and are not determined here.
        </li>
        <li>
          DOT results show Hazardous Materials Table entries and rule-based hints. The shipper must
          classify the material (49 CFR 173 Subpart D) and select the most specific accurate
          description.
        </li>
        <li>
          Compatibility groups are a conservative screen modeled on EPA-600/2-80-076. They catch
          common dangerous pairings but cannot prove two materials are compatible.
        </li>
        <li>
          Segregation follows the highway table (49 CFR 177.848). Rail, vessel and air have their
          own rules.
        </li>
        <li>State hazardous waste rules may be broader than federal rules.</li>
      </ul>
    </section>

    <section class="card" aria-labelledby="reg-h">
      <h2 id="reg-h">Regulatory data in this release</h2>
      @if (sources(); as list) {
        <ul>
          @for (s of list; track s.citation) {
            <li>
              <a [href]="s.url" target="_blank" rel="noopener noreferrer">{{ s.citation }}</a> —
              eCFR as of {{ s.ecfrDate }}, imported {{ s.retrievedAt }}
            </li>
          }
        </ul>
      } @else {
        <p>Regulatory data versions are unavailable offline.</p>
      }
    </section>

    <section class="card" aria-labelledby="ext-h">
      <h2 id="ext-h">Other references</h2>
      <ul>
        <li>
          <a href="https://pubchem.ncbi.nlm.nih.gov/" target="_blank" rel="noopener noreferrer"
            >PubChem</a
          >
          (NIH): names, CAS numbers, GHS classifications, physical properties
        </li>
        <li>
          <a href="https://cameochemicals.noaa.gov/" target="_blank" rel="noopener noreferrer"
            >CAMEO Chemicals</a
          >
          (NOAA): reactivity predictions and response information
        </li>
        <li>
          <a
            href="https://www.phmsa.dot.gov/hazmat/erg/emergency-response-guidebook-erg"
            target="_blank"
            rel="noopener noreferrer"
            >Emergency Response Guidebook</a
          >
          (PHMSA)
        </li>
        <li>
          <a href="https://www.epa.gov/hw-sw846" target="_blank" rel="noopener noreferrer"
            >SW-846 Test Methods</a
          >
          (EPA)
        </li>
        <li>
          <a href="https://www.cdc.gov/niosh/npg/" target="_blank" rel="noopener noreferrer"
            >NIOSH Pocket Guide to Chemical Hazards</a
          >
        </li>
      </ul>
    </section>
  `,
})
export class SourcesPage {
  readonly disclaimer = DISCLAIMER;
  readonly sources = toSignal(
    inject(ApiService)
      .sources()
      .pipe(catchError(() => of(null))),
  );
}
