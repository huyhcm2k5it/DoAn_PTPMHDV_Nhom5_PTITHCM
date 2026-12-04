// Transport deadlines only; business state remains in each owner's outbox.
const retired = new WeakSet();
function retire(channel) {
  if (!channel || retired.has(channel)) return;
  retired.add(channel);
  try {
    Promise.resolve(channel.close?.()).catch(() => {});
  } catch {
    /* already closed */
  }
}
async function withDeadline(operation, timeoutMs = 3000, onTimeout = () => {}) {
  let active = true,
    timer;
  const ensureActive = () => {
    if (!active)
      throw Object.assign(new Error('Publisher deadline exceeded.'), {
        code: 'OUTBOX_PUBLISH_TIMEOUT',
      });
  };
  try {
    return await Promise.race([
      Promise.resolve().then(() => operation(ensureActive)),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          active = false;
          onTimeout();
          reject(
            Object.assign(new Error('Publisher deadline exceeded.'), {
              code: 'OUTBOX_PUBLISH_TIMEOUT',
            }),
          );
        }, timeoutMs);
      }),
    ]);
  } finally {
    active = false;
    clearTimeout(timer);
  }
}
function confirmedPublish(channel, operation, timeoutMs = 3000) {
  if (retired.has(channel) || typeof channel?.waitForConfirms !== 'function')
    return Promise.reject(new Error('Live confirm channel required.'));
  return withDeadline(
    async (ensureActive) => {
      await operation(ensureActive);
      await channel.waitForConfirms();
      ensureActive();
    },
    timeoutMs,
    () => retire(channel),
  );
}
function createOutboxPublishJob({ broker, publishBatch, timeoutMs = 3000 }) {
  let channel,
    closed = false;
  return {
    async run() {
      if (closed) return;
      try {
        if (!channel || retired.has(channel)) {
          await withDeadline(async (ensureActive) => {
            const created = await broker.createConfirmChannel();
            try {
              ensureActive();
              if (closed) throw new Error('Publisher closed.');
            } catch (error) {
              retire(created);
              throw error;
            }
            channel = created;
            created.on('error', () => {});
            created.on('close', () => {
              if (channel === created) channel = undefined;
            });
          }, timeoutMs);
        }
        return await publishBatch(channel);
      } catch (error) {
        retire(channel);
        channel = undefined;
        throw error;
      }
    },
    async close() {
      closed = true;
      retire(channel);
      channel = undefined;
    },
  };
}
module.exports = { confirmedPublish, createOutboxPublishJob };
