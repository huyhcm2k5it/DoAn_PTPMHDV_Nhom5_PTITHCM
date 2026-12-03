const test = require('node:test');
const assert = require('node:assert/strict');
const { configureSlotCache } = require('../src/configs/redis');
const {
  createSlotCache,
  setSlotCache,
} = require('../src/services/slot-cache.service');

test('unavailable cache reconnects slowly without blocking application startup', async () => {
  const client = await configureSlotCache({ url: 'redis://127.0.0.1:1' });
  try {
    assert.equal(client.options.socket.connectTimeout, 30000);
    for (const attempt of [0, 1, 100])
      assert.equal(client.options.socket.reconnectStrategy(attempt), 30000);
  } finally {
    client.destroy();
    setSlotCache(createSlotCache());
  }
});
