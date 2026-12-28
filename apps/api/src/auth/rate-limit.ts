/** Janela fixa em memória (por processo). */
export class RateLimiter {
  private readonly buckets = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  /** Conta a tentativa e indica se ela pode prosseguir. */
  hit(key: string): boolean {
    const time = this.now();
    let bucket = this.buckets.get(key);
    if (!bucket || bucket.resetAt <= time) {
      if (this.buckets.size >= 10_000) this.prune(time);
      bucket = { count: 0, resetAt: time + this.windowMs };
      this.buckets.set(key, bucket);
    }
    bucket.count += 1;
    return bucket.count <= this.limit;
  }

  refund(key: string): void {
    const bucket = this.buckets.get(key);
    if (bucket && bucket.count > 0) bucket.count -= 1;
  }

  private prune(time: number): void {
    for (const [key, bucket] of this.buckets) if (bucket.resetAt <= time) this.buckets.delete(key);
    // Ainda cheio: descarta os mais antigos para limitar a memória.
    for (const key of this.buckets.keys()) {
      if (this.buckets.size < 9_000) break;
      this.buckets.delete(key);
    }
  }
}
