import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from './core/auth.service';
import { PackStore } from './core/pack.store';
import { RUNTIME_CONFIG } from './core/runtime-config';

@Component({
  selector: 'alp-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './app.html',
  styleUrl: './app.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {
  readonly auth = inject(AuthService);
  readonly pack = inject(PackStore);
  readonly environment = inject(RUNTIME_CONFIG).environment;

  readonly nav = [
    { path: '/', label: 'Identify', exact: true },
    { path: '/unknown', label: 'Unknown', exact: false },
    { path: '/pack', label: 'Lab pack', exact: false },
    { path: '/sources', label: 'Sources', exact: false },
  ];

  focusMain(event: Event) {
    event.preventDefault();
    document.getElementById('main')?.focus();
  }
}
