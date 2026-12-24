// Fetch-based SSE keeps bearer credentials in headers, including across origins.
// Native EventSource cannot set Authorization and would put the session in a URL.
const MAX_EVENT_CHARS = 8 * 1024 * 1024;

export class SSEParser {
  private lineParts: string[];
  private lineLength: number;
  private skipLF: boolean;
  private dataParts: string[];
  private dataLength: number;
  private event: string;
  private id: string;

  constructor(
    lastEventID: string,
    private emit: (event: MessageEvent) => void,
    private cursor: (id: string) => void,
    private retry: (delay: number) => void,
  ) {
    this.lineParts = [];
    this.lineLength = 0;
    this.skipLF = false;
    this.dataParts = [];
    this.dataLength = 0;
    this.event = "";
    this.id = lastEventID;
  }

  feed(chunk: string): void {
    let offset = 0;
    if (this.skipLF) {
      this.skipLF = false;
      if (chunk.startsWith("\n")) offset = 1;
    }

    while (offset < chunk.length) {
      const cr = chunk.indexOf("\r", offset);
      const lf = chunk.indexOf("\n", offset);
      let end = cr;
      if (end < 0 || (lf >= 0 && lf < end)) end = lf;
      if (end < 0) {
        this.appendLine(chunk.slice(offset));
        return;
      }

      this.appendLine(chunk.slice(offset, end));
      this.consumeLine();
      if (chunk.charCodeAt(end) === 13) {
        offset = end + 1;
        if (offset === chunk.length) {
          this.skipLF = true;
          return;
        }
        if (chunk.charCodeAt(offset) === 10) offset++;
      } else {
        offset = end + 1;
      }
    }
  }

  private appendLine(part: string): void {
    if (!part) return;
    this.lineParts.push(part);
    this.lineLength += part.length;
    if (this.lineLength + this.dataLength > MAX_EVENT_CHARS) throw new Error("SSE event too large");
  }

  private consumeLine(): void {
    const line = this.lineParts.join("");
    this.lineParts = [];
    this.lineLength = 0;
    if (line === "") {
      this.cursor(this.id);
      if (this.dataLength > 0) {
        const data = this.dataParts.join("");
        this.emit(new MessageEvent(this.event || "message", { data: data.slice(0, -1), lastEventId: this.id }));
      }
      this.dataParts = [];
      this.dataLength = 0;
      this.event = "";
      return;
    }
    if (line.startsWith(":")) return;
    const colon = line.indexOf(":");
    const field = colon < 0 ? line : line.slice(0, colon);
    let value = colon < 0 ? "" : line.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "data") {
      this.dataParts.push(value, "\n");
      this.dataLength += value.length + 1;
      if (this.dataLength > MAX_EVENT_CHARS) throw new Error("SSE event too large");
    } else if (field === "event") {
      this.event = value;
    } else if (field === "id") {
      if (!value.includes("\0")) this.id = value;
    } else if (field === "retry" && /^\d+$/.test(value)) {
      this.retry(Math.max(100, Math.min(60000, Number(value))));
    }
  }
}

export class SSEStream extends EventTarget {
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  private controller = new AbortController();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private lastEventID: string;
  private retryDelay = 3000;

  constructor(
    private url: string,
    private getToken: () => string | null,
    private unauthorized: () => void,
  ) {
    super();
    this.lastEventID = "";
    void this.connect();
  }

  close(): void {
    this.controller.abort();
    clearTimeout(this.timer);
  }

  private event(event: Event): void {
    if (this.controller.signal.aborted) return;
    if (event.type === "open") this.onopen?.(event);
    else if (event.type === "error") this.onerror?.(event);
    else if (event.type === "message") this.onmessage?.(event as MessageEvent);
    this.dispatchEvent(event);
  }

  private async connect(): Promise<void> {
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    try {
      const headers: Record<string, string> = { Accept: "text/event-stream" };
      const token = this.getToken();
      if (token) headers.Authorization = `Bearer ${token}`;
      if (this.lastEventID) headers["Last-Event-ID"] = this.lastEventID;
      const response = await fetch(this.url, {
        headers,
        signal: this.controller.signal,
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
      });
      if (response.status === 401 || response.status === 403 || response.status === 204) {
        if (response.status !== 204) this.event(new Event("error"));
        this.close();
        if (response.status === 401) this.unauthorized();
        return;
      }
      if (
        !response.ok ||
        !response.headers.get("Content-Type")?.toLowerCase().startsWith("text/event-stream") ||
        !response.body
      ) {
        await response.body?.cancel();
        throw new Error("SSE connection failed");
      }
      this.event(new Event("open"));
      const parser = new SSEParser(
        this.lastEventID,
        (event) => this.event(event),
        (id) => {
          this.lastEventID = id;
        },
        (delay) => {
          this.retryDelay = delay;
        },
      );
      const decoder = new TextDecoder();
      reader = response.body.getReader();
      while (!this.controller.signal.aborted) {
        const { done, value } = await reader.read();
        if (done) break;
        parser.feed(decoder.decode(value, { stream: true }));
      }
    } catch {
      // Network loss and malformed responses retry; close/401 abort permanently.
    } finally {
      await reader?.cancel().catch(() => {
        // An already-failed reader may reject cancellation too.
      });
      reader?.releaseLock();
      if (!this.controller.signal.aborted) {
        this.event(new Event("error"));
        if (!this.controller.signal.aborted) this.timer = setTimeout(() => void this.connect(), this.retryDelay);
      }
    }
  }
}
