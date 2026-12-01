// Serial read-only polling: pause background tabs and back off after failures.
// The caller owns domain state, errors, and when the operation is complete.
export function pollWhileVisible(
  read: () => Promise<boolean | void>,
  interval: number,
  { immediate = true }: { immediate?: boolean } = {},
) {
  let stopped = false;
  let running = false;
  let failures = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const schedule = () => {
    if (!stopped && document.visibilityState !== 'hidden')
      timer = setTimeout(
        run,
        Math.min(30_000, interval * 2 ** Math.min(failures, 4)),
      );
  };
  async function run() {
    if (stopped || running || document.visibilityState === 'hidden') return;
    running = true;
    try {
      if ((await read()) === false) {
        stop();
        return;
      }
      failures = 0;
    } catch {
      failures++;
    } finally {
      running = false;
      schedule();
    }
  }
  function onVisibility() {
    clearTimeout(timer);
    if (document.visibilityState !== 'hidden') void run();
  }
  function stop() {
    stopped = true;
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', onVisibility);
  }
  document.addEventListener('visibilitychange', onVisibility);
  if (immediate) void run();
  else schedule();
  return stop;
}
