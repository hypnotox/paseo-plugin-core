import assert from "node:assert/strict";
import { once } from "node:events";
import { connect, createServer } from "node:net";
import { test } from "node:test";
import { listen, request } from "paseo-plugin-core/runtime/transport";

const deadline = () => AbortSignal.timeout(5000);

test("the runtime exchanges one JSON call per connection, including fragmented UTF-8 frames", async (t) => {
  const endpoint = await listen(async (message) => {
    if (message === "fail") throw new Error("handler failed");
    if (message === "void") return;
    return { reply: message };
  });
  t.after(() => endpoint.close());
  const messages = [null, 0, false, ["🔔\n".repeat(50_000)], { nested: true }];
  const replies = await Promise.all(messages.map((message) => request(endpoint, message, deadline())));
  assert.deepEqual(
    replies,
    messages.map((reply) => ({ reply })),
  );
  assert.equal(await request(endpoint, "void", deadline()), undefined);
  await assert.rejects(request(endpoint, "fail", deadline()), /handler failed/);
});

test("malformed peers, oversized frames and wrong secrets cannot dispatch a call", async (t) => {
  const calls = [];
  const endpoint = await listen(async (message) => calls.push(message));
  t.after(() => endpoint.close());
  const socket = connect(endpoint.port, "127.0.0.1");
  socket.write("invalid greeting\n");
  await once(socket, "close", { signal: deadline() });
  await assert.rejects(request({ ...endpoint, secret: "incorrect" }, "private", deadline()));
  await assert.rejects(request(endpoint, "x".repeat(8 * 1024 * 1024), deadline()), /large/);
  await request(endpoint, "valid", deadline());
  assert.deepEqual(calls, ["valid"]);
});

test("a stale port receives neither the request nor the secret before authentication", async (t) => {
  const seen = [];
  const server = createServer((socket) => {
    socket.on("data", (chunk) => seen.push(chunk));
    socket.once("data", () => socket.write(`${"0".repeat(128)}\n`));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const endpoint = { port: server.address().port, secret: "the secret" };
  await assert.rejects(request(endpoint, "the input", deadline()), /authenticat/i);
  assert.ok(seen.length > 0);
  assert.doesNotMatch(Buffer.concat(seen).toString(), /the input|the secret/);
});

test("the caller's deadline also covers a stalled handshake", { timeout: 5000 }, async (t) => {
  const server = createServer((socket) => socket.resume());
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const endpoint = { port: server.address().port, secret: "the secret" };
  await assert.rejects(request(endpoint, "wait", AbortSignal.timeout(50)), { name: "TimeoutError" });
});

test("client cancellation aborts the active handler", { timeout: 5000 }, async (t) => {
  const started = Promise.withResolvers();
  const endpoint = await listen(async (_, signal) => {
    started.resolve(signal);
    await once(signal, "abort");
  });
  t.after(() => endpoint.close());
  const controller = new AbortController();
  const result = request(endpoint, "wait", controller.signal);
  const signal = await started.promise;
  const cancelled = once(signal, "abort");
  controller.abort(new Error("cancelled call"));
  await assert.rejects(result, /cancelled call/);
  await cancelled;
  await assert.rejects(request(endpoint, "again", controller.signal), /cancelled call/);
});

test("shutdown closes idle connections and aborts active calls", { timeout: 5000 }, async () => {
  const started = Promise.withResolvers();
  const endpoint = await listen(async (_, signal) => {
    started.resolve(signal);
    await once(signal, "abort");
  });
  const idle = connect(endpoint.port, "127.0.0.1");
  const idleClosed = once(idle, "close");
  const failed = assert.rejects(request(endpoint, "wait", deadline()));
  const signal = await started.promise;
  const cancelled = once(signal, "abort");
  await endpoint.close();
  assert.equal(signal.aborted, true);
  await Promise.all([cancelled, failed, idleClosed]);
  await assert.rejects(request(endpoint, "later", deadline()));
});
