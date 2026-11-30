import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '../testing/a11y';
import { testProviders } from '../testing/providers';
import { App } from './app';
import { PackStore } from './core/pack.store';

describe('App shell', () => {
  beforeEach(() => {
    try {
      localStorage.clear();
    } catch {
      /* ignore */
    }
    TestBed.configureTestingModule({ imports: [App], providers: testProviders() });
  });

  it('renders landmarks, skip link and navigation', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('a.skip-link')?.getAttribute('href')).toBe('#main');
    expect(el.querySelector('main#main')).toBeTruthy();
    const links = [...el.querySelectorAll('nav a')].map((a) => a.textContent?.trim());
    expect(links).toEqual(['Identify', 'Unknown', 'Lab pack', 'Sources']);
    expect(el.textContent).toContain('Decision support for trained personnel');
    await expectNoA11yViolations(el);
  });

  it('shows the pack item count and environment badge', async () => {
    TestBed.inject(PackStore).add({
      name: 'Acetone',
      hazardClass: '3',
      physicalState: 'liquid',
      inner: { material: 'glass', capacityL: 1 },
      reactiveGroups: [],
    });
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('nav .count')?.textContent).toContain('1');
    expect(el.querySelector('.env')?.textContent).toContain('test');
  });

  it('moves focus to main content from the skip link', async () => {
    const fixture = TestBed.createComponent(App);
    document.body.appendChild(fixture.nativeElement);
    await fixture.whenStable();
    (fixture.nativeElement as HTMLElement).querySelector<HTMLAnchorElement>('a.skip-link')!.click();
    expect(document.activeElement?.id).toBe('main');
    fixture.nativeElement.remove();
  });
});
