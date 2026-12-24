import type { Request, Response } from 'express';
import { AppError } from './errors';

/**
 * Lets only so many run at once, in all and for each caller (by address). The others wait their turn instead of being
 * refused, so a page with many pictures still loads, and one caller cannot take every place. A turn ends with the answer,
 * or when the caller goes away. Counts in this process only.
 */
export class Turns {
  private running = 0;
  private readonly each = new Map<string, number>();
  private waiting: { key: string; go: () => void }[] = [];
  constructor(private readonly limit: { total: number; each: number }) {}

  /** Resolves when it is this request's turn. Refuses a caller who has gone. */
  take(req: Request, res: Response): Promise<void> {
    const key = req.ip ?? '';
    return new Promise((resolve, reject) => {
      const gone = () => reject(new AppError('NOT_FOUND', 'The caller has gone'));
      // Its "close" is over, so nothing would ever give this turn back.
      if (res.destroyed) { gone(); return; }
      const waiter = { key, go: () => { started = true; resolve(); } };
      let started = false;
      res.once('close', () => {
        if (!started) { this.waiting = this.waiting.filter((w) => w !== waiter); gone(); return; }
        this.running--;
        const left = (this.each.get(key) ?? 1) - 1;
        if (left) this.each.set(key, left); else this.each.delete(key);
        this.next();
      });
      this.waiting.push(waiter);
      this.next();
    });
  }

  private next() {
    while (this.running < this.limit.total) {
      const i = this.waiting.findIndex((w) => (this.each.get(w.key) ?? 0) < this.limit.each);
      if (i < 0) return;
      const [w] = this.waiting.splice(i, 1);
      this.running++;
      this.each.set(w!.key, (this.each.get(w!.key) ?? 0) + 1);
      w!.go();
    }
  }
}
