import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from './auth.service';

@Component({
  selector: 'alp-auth-callback',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h1>Signing in…</h1>
    @if (error()) {
      <div class="sev sev-violation" role="alert">
        <strong>Sign-in failed.</strong> {{ error() }}
      </div>
      <button class="btn" type="button" (click)="retry()">Try again</button>
    } @else {
      <p role="status">Completing sign-in.</p>
    }
  `,
})
export class AuthCallback implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  readonly error = signal<string | null>(null);

  async ngOnInit() {
    try {
      const next = await this.auth.handleCallback(window.location.search);
      await this.router.navigateByUrl(next, { replaceUrl: true });
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }

  retry() {
    void this.auth.login('/');
  }
}
