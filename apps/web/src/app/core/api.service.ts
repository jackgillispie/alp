import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Assessment, DatasetSource, HmtEntry, ListedWaste, ParsedQuery } from '@alp/domain';
import { Observable, catchError, throwError } from 'rxjs';
import { RUNTIME_CONFIG } from './runtime-config';

export interface CompoundSummary {
  cid: number;
  name: string;
  formula?: string;
}

export interface IdentifyResult {
  query: ParsedQuery;
  candidates: CompoundSummary[];
  hmt: HmtEntry[];
  listed?: ListedWaste;
}

/** Errors surfaced to users in plain language; details stay in the console. */
export class ApiError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function toApiError(err: unknown): Observable<never> {
  if (err instanceof HttpErrorResponse) {
    const message =
      err.status === 0
        ? 'You appear to be offline. Saved lookups still work; new lookups need a connection.'
        : err.status === 503
          ? 'The chemical database is temporarily unavailable. Try again shortly.'
          : err.status === 404
            ? 'Not found.'
            : err.status === 400
              ? 'That input was not accepted. Check it and try again.'
              : 'Something went wrong. Try again.';
    return throwError(() => new ApiError(message, err.status));
  }
  return throwError(() => err);
}

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);
  private readonly base = `${inject(RUNTIME_CONFIG).apiBaseUrl}/v1`;

  identify(q: string): Observable<IdentifyResult> {
    return this.http
      .get<IdentifyResult>(`${this.base}/identify`, { params: new HttpParams().set('q', q) })
      .pipe(catchError(toApiError));
  }

  autocomplete(q: string): Observable<string[]> {
    return this.http
      .get<string[]>(`${this.base}/autocomplete`, { params: new HttpParams().set('q', q) })
      .pipe(catchError(toApiError));
  }

  assessment(cid: number): Observable<Assessment> {
    return this.http.get<Assessment>(`${this.base}/chemicals/${cid}`).pipe(catchError(toApiError));
  }

  hmtById(id: string): Observable<HmtEntry[]> {
    return this.http
      .get<HmtEntry[]>(`${this.base}/dot/hmt`, { params: new HttpParams().set('id', id) })
      .pipe(catchError(toApiError));
  }

  sources(): Observable<DatasetSource[]> {
    return this.http
      .get<DatasetSource[]>(`${this.base}/regulatory/sources`)
      .pipe(catchError(toApiError));
  }
}
