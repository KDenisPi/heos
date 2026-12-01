import { describe, expect, it } from "vitest";
import { formatStream } from "./theme";

const none = { codec: null, bitrate_kbps: null, sample_rate: null, bit_depth: null, channels: null };

describe("formatStream", () => {
  it("formats a lossy stream", () => {
    expect(formatStream({ ...none, codec: "AAC", bitrate_kbps: 254, sample_rate: 44100 })).toBe("AAC · 254 kbit · 44.1 KHz");
  });
  it("formats a hi-res file", () => {
    expect(formatStream({ ...none, codec: "FLAC", sample_rate: 96000, bit_depth: 24 })).toBe("FLAC · 96 KHz / 24-bit");
  });
  it("keeps numbers short", () => {
    expect(formatStream({ ...none, bitrate_kbps: 1411, sample_rate: 88200 })).toBe("1411 kbit · 88.2 KHz");
    expect(formatStream({ ...none, sample_rate: 22050 })).toBe("22.1 KHz");
  });
  it("is empty when nothing is known", () => {
    expect(formatStream(null)).toBe("");
    expect(formatStream(none)).toBe("");
  });
});
