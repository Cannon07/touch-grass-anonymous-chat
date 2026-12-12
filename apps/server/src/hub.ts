import type { ServerEvent } from "@touch-grass/shared";

interface Socket {
  send(data: string): void;
  close(): void;
}

/** Live connections, by account. The events themselves never mention accounts. */
export class Hub {
  #sockets = new Map<string, Set<Socket>>();

  add(accountId: string, socket: Socket): () => void {
    const set = this.#sockets.get(accountId) ?? new Set();
    this.#sockets.set(accountId, set.add(socket));
    return () => {
      set.delete(socket);
      if (set.size === 0 && this.#sockets.get(accountId) === set) this.#sockets.delete(accountId);
    };
  }

  send(accountId: string, event: ServerEvent): void {
    const data = JSON.stringify(event);
    for (const socket of this.#sockets.get(accountId) ?? []) socket.send(data);
  }

  disconnect(accountId: string): void {
    for (const socket of this.#sockets.get(accountId) ?? []) socket.close();
  }
}
