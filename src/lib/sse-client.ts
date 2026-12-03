export interface SseMessage {
  event: string;
  data: unknown;
}

export function createSseParser(onMessage: (m: SseMessage) => void) {
  let buffer = '';

  const emitBlock = (block: string) => {
    let event = 'message';
    const data: string[] = [];
    for (const line of block.split('\n')) {
      if (!line || line.startsWith(':')) continue; // comment / keep-alive
      const i = line.indexOf(':');
      const field = i === -1 ? line : line.slice(0, i);
      let value = i === -1 ? '' : line.slice(i + 1);
      if (value.startsWith(' ')) value = value.slice(1);
      if (field === 'event') event = value;
      else if (field === 'data') data.push(value);
    }
    if (!data.length) return;
    const text = data.join('\n');
    let parsed: unknown = text;
    try {
      parsed = JSON.parse(text);
    } catch {
      /* plain text data */
    }
    onMessage({ event, data: parsed });
  };

  return {
    push(chunk: string) {
      buffer = (buffer + chunk).replace(/\r\n/g, '\n');
      let end: number;
      while ((end = buffer.indexOf('\n\n')) !== -1) {
        emitBlock(buffer.slice(0, end));
        buffer = buffer.slice(end + 2);
      }
    },
    flush() {
      if (buffer.trim()) emitBlock(buffer);
      buffer = '';
    },
  };
}

/** Reads the streaming response from fetch() (works with POST requests, unlike EventSource). */
export async function readSse(
  res: Response,
  onMessage: (m: SseMessage) => void,
) {
  if (!res.body) throw new Error('The server sent no stream');
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const parser = createSseParser(onMessage);
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parser.push(decoder.decode(value, { stream: true }));
  }
  parser.flush();
}
