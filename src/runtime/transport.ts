import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { once } from "node:events";
import { connect, createServer, type Socket } from "node:net";
import { errorMessage, isRecord } from "../index.js";

export interface Endpoint {
  readonly port: number;
  readonly secret: string;
}

type Handler = (message: unknown, signal: AbortSignal) => Promise<unknown>;
const HOST = "127.0.0.1";
const MAX_FRAME = 8 * 1024 * 1024;
const HEX_LENGTH = 64;

function nonce(): string {
  return randomBytes(32).toString("hex");
}

// Each side supplies a fresh nonce. Bind each proof to its role and the
// peer's challenge so a recorded exchange can't be replayed or reflected.
function mac(secret: string, context: string, body: string): string {
  return createHmac("sha256", secret).update(context).update(body).digest("hex");
}

function frame(secret: string, context: string, body: string): string {
  if (Buffer.byteLength(body) + HEX_LENGTH + 1 > MAX_FRAME) throw new RangeError("Runtime frame too large");
  return `${mac(secret, context, body)}${body}\n`;
}

// Peers alternate frames. A second frame in the same read is never valid.
async function receive(socket: Socket, secret: string, context: string, limit = MAX_FRAME): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of socket.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) throw new RangeError("Runtime frame too large");
    chunks.push(chunk);
    const end = chunk.indexOf(10);
    if (end < 0) continue;
    if (end !== chunk.length - 1) throw new Error("Unexpected data after runtime frame");
    const data = Buffer.concat(chunks, size);
    const proof = data.subarray(0, HEX_LENGTH);
    const body = data.toString("utf8", HEX_LENGTH, size - 1);
    if (proof.length !== HEX_LENGTH || !timingSafeEqual(proof, Buffer.from(mac(secret, context, body)))) {
      throw new Error("Runtime authentication failed");
    }
    return body;
  }
  throw new Error("Runtime connection closed before reply");
}

async function receiveNonce(socket: Socket, secret: string, context: string): Promise<string> {
  const value = await receive(socket, secret, context, 2 * HEX_LENGTH + 1);
  if (!/^[0-9a-f]{64}$/.test(value)) throw new Error("Invalid runtime nonce");
  return value;
}

async function serve(socket: Socket, secret: string, handler: Handler, signal: AbortSignal): Promise<void> {
  const timeout = setTimeout(() => socket.destroy(), 10_000);
  const challenge = nonce();
  let client: string;
  let input: unknown;
  try {
    client = await receiveNonce(socket, secret, "client");
    socket.write(frame(secret, `server:${client}`, challenge));
    input = JSON.parse(await receive(socket, secret, `request:${challenge}`));
  } finally {
    clearTimeout(timeout);
  }
  signal.throwIfAborted();
  socket.resume();
  const context = `response:${client}`;
  let response: string;
  try {
    response = frame(secret, context, JSON.stringify({ result: await handler(input, signal) }));
  } catch (error) {
    response = frame(secret, context, JSON.stringify({ error: errorMessage(error) }));
  }
  socket.end(response, () => socket.destroy());
}

/** Start a private loopback endpoint. Closing it disconnects callers and aborts active handlers. */
export async function listen(handler: Handler): Promise<Endpoint & { close(): Promise<void> }> {
  const secret = nonce();
  const sockets = new Map<Socket, AbortController>();
  const server = createServer((socket) => {
    const controller = new AbortController();
    sockets.set(socket, controller);
    socket.once("close", () => {
      sockets.delete(socket);
      controller.abort();
    });
    socket.on("error", () => socket.destroy());
    serve(socket, secret, handler, controller.signal).catch(() => socket.destroy());
  });
  server.listen(0, HOST);
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing runtime port");
  return {
    port: address.port,
    secret,
    close() {
      return new Promise<void>((resolve) => {
        server.close(() => resolve());
        for (const [socket, controller] of sockets) {
          controller.abort();
          socket.destroy();
        }
      });
    },
  };
}

/** Send a single JSON request after authenticating the listener. The caller supplies the deadline. */
export async function request({ port, secret }: Endpoint, message: unknown, signal: AbortSignal): Promise<unknown> {
  signal.throwIfAborted();
  const socket = connect({ host: HOST, port, signal });
  try {
    const client = nonce();
    socket.write(frame(secret, "client", client));
    const challenge = await receiveNonce(socket, secret, `server:${client}`);
    socket.write(frame(secret, `request:${challenge}`, JSON.stringify(message)));
    const reply: unknown = JSON.parse(await receive(socket, secret, `response:${client}`));
    if (!isRecord(reply)) throw new Error("Invalid runtime reply");
    if (typeof reply.error === "string") throw new Error(reply.error);
    return reply.result;
  } catch (error) {
    signal.throwIfAborted();
    throw error;
  } finally {
    socket.destroy();
  }
}
