import { describe, expect, test } from "vitest";
import { createSerialQueue } from "../src/lib/queue.js";

describe("serial queue", () => {
  test("keeps order and drops the oldest chunk still waiting", async () => {
    const ran = [];
    const dropped = [];
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    const queue = createSerialQueue({
      maxPending: 2,
      onDrop() {
        dropped.push("drop");
      },
    });

    queue.push(async () => {
      ran.push("a");
      await gate;
    });
    queue.push(async () => ran.push("b"));
    queue.push(async () => ran.push("c"));
    queue.push(async () => ran.push("d"));

    expect(dropped).toEqual(["drop"]);
    expect(queue.pending).toBe(2);
    release();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(ran).toEqual(["a", "c", "d"]);
  });
});
