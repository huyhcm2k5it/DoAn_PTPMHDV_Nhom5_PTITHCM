import { afterEach, expect, it, vi } from 'vitest';
import { pollWhileVisible } from '../src/features/clinical/polling';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('serializes slow reads and stops on a terminal state', async () => {
  vi.useFakeTimers();
  let finish!: (value: boolean) => void;
  const read = vi.fn(
    () =>
      new Promise<boolean>((resolve) => {
        finish = resolve;
      }),
  );
  const stop = pollWhileVisible(read, 1000);
  await vi.advanceTimersByTimeAsync(5000);
  expect(read).toHaveBeenCalledTimes(1);
  finish(false);
  await vi.advanceTimersByTimeAsync(10000);
  expect(read).toHaveBeenCalledTimes(1);
  stop();
});

it('pauses hidden tabs and resumes one read when visible', async () => {
  vi.useFakeTimers();
  const visible = vi.spyOn(document, 'visibilityState', 'get');
  visible.mockReturnValue('hidden');
  const read = vi.fn(async () => true);
  const stop = pollWhileVisible(read, 1000);
  await vi.advanceTimersByTimeAsync(4000);
  expect(read).not.toHaveBeenCalled();
  visible.mockReturnValue('visible');
  document.dispatchEvent(new Event('visibilitychange'));
  await vi.advanceTimersByTimeAsync(0);
  expect(read).toHaveBeenCalledTimes(1);
  stop();
  await vi.advanceTimersByTimeAsync(4000);
  expect(read).toHaveBeenCalledTimes(1);
});

it('backs off after failures and restores the normal interval after success', async () => {
  vi.useFakeTimers();
  const read = vi
    .fn()
    .mockRejectedValueOnce(new Error('503'))
    .mockResolvedValue(true);
  const stop = pollWhileVisible(read, 1000);
  await vi.advanceTimersByTimeAsync(1000);
  expect(read).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1000);
  expect(read).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(1000);
  expect(read).toHaveBeenCalledTimes(3);
  stop();
});
