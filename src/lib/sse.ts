/**
 * Converts an async generator into a Server-Sent Events (SSE) response.
 * Even if the client disconnects mid-way, the generator keeps running to completion so the workflow isn't
 * left half-done (e.g., cancelled but not refunded), which would corrupt state. Only sending events stops.
 */
export function sseResponse(gen: AsyncGenerator<{ type: string }>): Response {
  const enc = new TextEncoder();
  let open = true;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        if (!open) return;
        try {
          controller.enqueue(
            enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
          );
        } catch {
          open = false;
        }
      };
      try {
        for await (const ev of gen) send(ev.type, ev);
      } catch (e) {
        send('error', {
          type: 'error',
          message: e instanceof Error ? e.message : 'Unexpected error',
        });
      } finally {
        if (open) controller.close();
      }
    },
    cancel() {
      open = false;
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
