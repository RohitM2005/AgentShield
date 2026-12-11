export class SessionBoundary {
  private controller = new AbortController();
  private token: string | null = null;
  private expires = 0;
  revision = 0;

  constructor(private readonly now: () => number = Date.now) {}

  get generation(): AbortSignal { return this.controller.signal; }

  rotate(): AbortSignal {
    this.token = null;
    this.expires = 0;
    const previous = this.controller;
    this.controller = new AbortController();
    this.revision++;
    previous.abort();
    return this.generation;
  }

  isCurrent(generation: AbortSignal): boolean {
    return generation === this.generation && (!this.token || this.expires > this.now());
  }

  activate(generation: AbortSignal, token: string, expiresAt: string): boolean {
    const expires = Date.parse(expiresAt);
    if (!this.isCurrent(generation) || !(expires > this.now())) return false;
    this.token = token;
    this.expires = expires;
    return true;
  }

  tokenFor(generation: AbortSignal): string | null {
    return this.isCurrent(generation) ? this.token : null;
  }
}

export const sessionBoundary = new SessionBoundary();

export function viewRequest(boundary: SessionBoundary, view: AbortSignal) {
  const generation = boundary.generation;
  return { signal: view, isCurrent: () => !view.aborted && boundary.isCurrent(generation) };
}
