import { describe, expect, it } from 'vitest';

import { createSseParser, readSse, type SseMessage } from '@/lib/sse-client';

const collect = () => {
  const out: SseMessage[] = [];
  return { out, parser: createSseParser((m) => out.push(m)) };
};

describe('SSE parser', () => {
  it('parses named JSON events', () => {
    const { out, parser } = collect();
    parser.push('event: step.verified\ndata: {"index":1,"ok":true}\n\n');
    expect(out).toEqual([
      { event: 'step.verified', data: { index: 1, ok: true } },
    ]);
  });

  it('handles several events in one chunk', () => {
    const { out, parser } = collect();
    parser.push('event: a\ndata: {"n":1}\n\nevent: b\ndata: {"n":2}\n\n');
    expect(out.map((m) => m.event)).toEqual(['a', 'b']);
  });

  it('waits for the blank line, even when a chunk breaks in the middle of a line', () => {
    const { out, parser } = collect();
    parser.push('event: step.sta');
    parser.push('rted\ndata: {"index"');
    expect(out).toHaveLength(0);
    parser.push(':0}\n\n');
    expect(out).toEqual([{ event: 'step.started', data: { index: 0 } }]);
  });

  it('handles CRLF, including a CR and LF that arrive in different chunks', () => {
    const { out, parser } = collect();
    parser.push('event: x\r\ndata: {"a":1}\r');
    parser.push('\n\r\n');
    expect(out).toEqual([{ event: 'x', data: { a: 1 } }]);
  });

  it('ignores comments and joins multi-line data', () => {
    const { out, parser } = collect();
    parser.push(': keep-alive\n\nevent: t\ndata: line one\ndata: line two\n\n');
    expect(out).toEqual([{ event: 't', data: 'line one\nline two' }]);
  });

  it('defaults the event name and keeps non-JSON data as text', () => {
    const { out, parser } = collect();
    parser.push('data: hello\n\n');
    expect(out).toEqual([{ event: 'message', data: 'hello' }]);
  });

  it('flush() delivers a final event that had no trailing blank line', () => {
    const { out, parser } = collect();
    parser.push('event: end\ndata: {"done":true}');
    parser.flush();
    expect(out).toEqual([{ event: 'end', data: { done: true } }]);
  });
});

describe('readSse', () => {
  it('reads a streamed Response in small pieces', async () => {
    const text = 'event: a\ndata: {"n":1}\n\nevent: b\ndata: {"n":2}\n\n';
    const enc = new TextEncoder();
    const stream = new ReadableStream({
      start(c) {
        for (let i = 0; i < text.length; i += 7)
          c.enqueue(enc.encode(text.slice(i, i + 7)));
        c.close();
      },
    });
    const got: SseMessage[] = [];
    await readSse(new Response(stream), (m) => got.push(m));
    expect(got.map((m) => m.event)).toEqual(['a', 'b']);
  });

  it('does not split a multi-byte character across chunks', async () => {
    const bytes = new TextEncoder().encode('event: m\ndata: {"t":"₹500"}\n\n');
    const cut = bytes.indexOf(0xe2) + 1; // ₹ ke beech mein todo
    const stream = new ReadableStream({
      start(c) {
        c.enqueue(bytes.slice(0, cut));
        c.enqueue(bytes.slice(cut));
        c.close();
      },
    });
    const got: SseMessage[] = [];
    await readSse(new Response(stream), (m) => got.push(m));
    expect(got[0].data).toEqual({ t: '₹500' });
  });
});
