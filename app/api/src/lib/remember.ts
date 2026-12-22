// Keeps an answer for a short while, so that a page many people open costs
// the database one query a minute instead of one query per visitor.

export interface Remembered<T> {
  (): Promise<T>;
  /** Throws the kept answer away, so the next call loads a fresh one. */
  forget(): void;
}

/** Wraps `load` so its answer is reused for `seconds` before it is loaded again. */
export function remember<T>(seconds: number, load: () => Promise<T>): Remembered<T> {
  let kept: { until: number; answer: Promise<T> } | null = null;

  const get = (): Promise<T> => {
    const now = Date.now();
    if (!kept || kept.until <= now) {
      // Keep the promise itself: visitors who arrive while the first query is
      // still running wait for that same query instead of starting their own.
      const answer = load();
      kept = { until: now + seconds * 1000, answer };
      // A failed load (the database was down, say) must not be kept.
      answer.catch(() => {
        if (kept?.answer === answer) kept = null;
      });
    }
    return kept.answer;
  };
  get.forget = () => {
    kept = null;
  };
  return get;
}
