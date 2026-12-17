/** Đếm request server (MSW) đã nhận; `until(n)` chờ tới request thứ n. */
export function createRequestCounter() {
  let count = 0;
  const waiters: { n: number; resolve: () => void }[] = [];
  return {
    get count() {
      return count;
    },
    hit() {
      count += 1;
      for (const waiter of waiters.filter((item) => item.n <= count)) {
        waiters.splice(waiters.indexOf(waiter), 1);
        waiter.resolve();
      }
    },
    until(n: number): Promise<void> {
      if (count >= n) return Promise.resolve();
      return new Promise((resolve) => {
        waiters.push({ n, resolve });
      });
    },
  };
}
