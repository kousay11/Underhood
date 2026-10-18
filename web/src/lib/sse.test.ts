import { describe, expect, it } from "vitest";
import { parseSse } from "./sse";

describe("parseSse", () => {
  it("parses one complete frame (event + data)", () => {
    const { events, rest } = parseSse('event: node\ndata: {"node":"intake"}\n\n');
    expect(events).toEqual([{ event: "node", data: '{"node":"intake"}' }]);
    expect(rest).toBe("");
  });

  it("defaults the event name to message when no event: line", () => {
    const { events } = parseSse('data: {"a":1}\n\n');
    expect(events).toEqual([{ event: "message", data: '{"a":1}' }]);
  });

  it("parses several frames in one buffer", () => {
    const { events, rest } = parseSse("event: a\ndata: 1\n\nevent: b\ndata: 2\n\n");
    expect(events.map((e) => e.event)).toEqual(["a", "b"]);
    expect(rest).toBe("");
  });

  it("keeps an incomplete trailing frame in rest", () => {
    const { events, rest } = parseSse("event: a\ndata: 1\n\nevent: b\ndata: {\"n\":2}\n");
    expect(events).toHaveLength(1);
    expect(rest).toBe("event: b\ndata: {\"n\":2}\n");
  });

  it("joins multiple data lines with \\n", () => {
    const { events } = parseSse("event: r\ndata: line1\ndata: line2\n\n");
    expect(events[0].data).toBe("line1\nline2");
  });

  it("handles CRLF endings", () => {
    const { events, rest } = parseSse("event: node\r\ndata: {\"x\":1}\r\n\r\n");
    expect(events).toEqual([{ event: "node", data: '{"x":1}' }]);
    expect(rest).toBe("");
  });

  it("ignores comment lines", () => {
    const { events } = parseSse(": keep-alive\nevent: n\ndata: 1\n\n");
    expect(events).toEqual([{ event: "n", data: "1" }]);
  });
});
