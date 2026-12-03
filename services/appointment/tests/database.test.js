const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { connectDatabase } = require('../src/configs/database');

test('Mongo connection bounds network stalls and retires idle sockets', async () => {
  const failure = new Error('Connection unavailable');
  const connect = mock.method(mongoose, 'createConnection', () => ({
    asPromise: () => Promise.reject(failure),
  }));
  try {
    await assert.rejects(
      connectDatabase('mongodb://localhost/appointment_db'),
      (error) => error === failure,
    );
    const options = connect.mock.calls[0].arguments[1];
    assert.equal(options.serverSelectionTimeoutMS, 5000);
    assert.equal(options.connectTimeoutMS, 5000);
    assert.equal(options.socketTimeoutMS, 10000);
    assert.equal(options.maxIdleTimeMS, 60000);
    assert.notEqual(options.retryReads, false);
  } finally {
    connect.mock.restore();
  }
});
