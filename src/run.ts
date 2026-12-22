import type { EndReason, Layer } from './types.js';

/** `finished` always resolves and never rejects. */
export abstract class Run {
  /** Recreated when the run is revived by reverse(). */
  finished!: Promise<EndReason>;
  reason: EndReason | null = null;
  private resolve!: (r: EndReason) => void;

  constructor(
    readonly layer: Layer,
    private readonly onEnd: (run: Run) => void,
  ) {
    this.arm();
  }

  private arm(): void {
    this.finished = new Promise((r) => (this.resolve = r));
  }

  protected revive(): void {
    this.reason = null;
    this.arm();
  }

  abstract update(dt: number): void;
  abstract skip(): void;

  /** Stops in place. */
  cancel(): void {
    this.end('cancelled');
  }

  protected end(reason: EndReason): void {
    if (this.reason) return;
    this.reason = reason;
    this.onEnd(this);
    this.resolve(reason);
  }
}
