// Pure SSE (text/event-stream) frame parser: turns the raw byte stream of
// POST /diag/run and /diag/resume into events. The server emits
// `event: <name>\ndata: <json>\n\n` frames (backend/server.py::_sse).

export interface SseEvent {
  event: string; // frame's event name (the server always sets one; "message" is the SSE default)
  data: string; // raw data payload (JSON — parse with JSON.parse at the call site)
}

/**
 * Extracts every complete frame from `buffer`. Incomplete trailing data is
 * returned as `rest` to be prepended to the next chunk.
 */
export function parseSse(buffer: string): { events: SseEvent[]; rest: string } {
  const events: SseEvent[] = [];
  let cursor = 0;
  for (;;) {
    const frame = takeFrame(buffer, cursor);
    if (!frame) return { events, rest: buffer.slice(cursor) };
    cursor += frame.text.length;
    let name = "message";
    let data = "";
    let hasData = false;
    for (const line of frame.text.split(/\r?\n/)) {
      if (!line || line.startsWith(":")) continue; // comments / blanks inside a frame
      if (line.startsWith("event:")) name = line.slice(6).trim();
      else if (line.startsWith("data:")) {
        data += (hasData ? "\n" : "") + line.slice(5).replace(/^ /, "");
        hasData = true;
      }
    }
    if (hasData) events.push({ event: name, data });
  }
}

/** Returns the first complete frame from `buffer` at or after `from` (frame = block ending in a blank line). */
function takeFrame(buffer: string, from: number): { text: string } | null {
  const start = buffer.indexOf("\n\n", from);
  if (start === -1) return null;
  // also treat \r\n\r\n as the delimiter: indexOf("\n\n") misses it
  const crlf = buffer.indexOf("\r\n\r\n", from);
  const end = crlf !== -1 && crlf < start ? crlf + 2 : start; // stop after the first \n of the blank line
  return { text: buffer.slice(from, end) };
}
