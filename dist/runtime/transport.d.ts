export interface Endpoint {
    readonly port: number;
    readonly secret: string;
}
type Handler = (message: unknown, signal: AbortSignal) => Promise<unknown>;
/** Start a private loopback endpoint. Closing it disconnects callers and aborts active handlers. */
export declare function listen(handler: Handler): Promise<Endpoint & {
    close(): Promise<void>;
}>;
/** Send a single JSON request after authenticating the listener. The caller supplies the deadline. */
export declare function request({ port, secret }: Endpoint, message: unknown, signal: AbortSignal): Promise<unknown>;
export {};
