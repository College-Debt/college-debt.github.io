import { describe, expect, it } from "vitest";
import {
  DEFAULT_DISC_MAX_BYTES,
  DEFAULT_DISC_MAX_SECONDS,
  DEFAULT_HORN_MAX_BYTES,
  DEFAULT_HORN_MAX_SECONDS,
  DEFAULT_PACK_LIMIT_BYTES,
  getAudioLimits,
  validateOggVorbis,
} from "../src/ogg";
import { HttpError } from "../src/types";

export function buildOggPage(opts: {
  headerType: number;
  granulePosition: bigint;
  serial?: number;
  sequence?: number;
  payload: Uint8Array;
}): Uint8Array {
  const payload = opts.payload;
  const segments: number[] = [];
  let rem = payload.length;
  while (rem >= 255) {
    segments.push(255);
    rem -= 255;
  }
  segments.push(rem);

  const page = new Uint8Array(27 + segments.length + payload.length);
  const view = new DataView(page.buffer);
  page[0] = 0x4f;
  page[1] = 0x67;
  page[2] = 0x67;
  page[3] = 0x53;
  page[4] = 0; // version
  page[5] = opts.headerType;
  view.setBigInt64(6, opts.granulePosition, true);
  view.setUint32(14, opts.serial ?? 1, true);
  view.setUint32(18, opts.sequence ?? 0, true);
  view.setUint32(22, 0, true); // crc not checked by lightweight parser
  page[26] = segments.length;
  for (let i = 0; i < segments.length; i++) {
    page[27 + i] = segments[i];
  }
  page.set(payload, 27 + segments.length);
  return page;
}

export function buildSyntheticOggVorbis(opts: {
  channels?: number;
  sampleRate?: number;
  durationSeconds: number;
  extraPaddingBytes?: number;
}): Uint8Array {
  const channels = opts.channels ?? 1;
  const sampleRate = opts.sampleRate ?? 44100;
  const idPacket = new Uint8Array(30);
  const idView = new DataView(idPacket.buffer);
  idPacket[0] = 0x01;
  idPacket.set([0x76, 0x6f, 0x72, 0x62, 0x69, 0x73], 1); // "vorbis"
  idView.setUint32(7, 0, true);
  idPacket[11] = channels;
  idView.setUint32(12, sampleRate, true);

  const page0 = buildOggPage({
    headerType: 0x02,
    granulePosition: 0n,
    sequence: 0,
    payload: idPacket,
  });

  const totalSamples = BigInt(Math.round(opts.durationSeconds * sampleRate));
  const audioPayload = new Uint8Array(32 + (opts.extraPaddingBytes ?? 0));
  const page1 = buildOggPage({
    headerType: 0x04,
    granulePosition: totalSamples,
    sequence: 1,
    payload: audioPayload,
  });

  const out = new Uint8Array(page0.length + page1.length);
  out.set(page0, 0);
  out.set(page1, page0.length);
  return out;
}

describe("getAudioLimits", () => {
  it("falls back to default caps when env vars are unset", () => {
    const limits = getAudioLimits({} as Env);
    expect(limits).toEqual({
      discMaxBytes: DEFAULT_DISC_MAX_BYTES,
      discMaxSeconds: DEFAULT_DISC_MAX_SECONDS,
      hornMaxBytes: DEFAULT_HORN_MAX_BYTES,
      hornMaxSeconds: DEFAULT_HORN_MAX_SECONDS,
      packLimitBytes: DEFAULT_PACK_LIMIT_BYTES,
    });
  });

  it("reads custom byte and duration limits from Worker env vars", () => {
    const limits = getAudioLimits({
      AUDIO_DISC_MAX_BYTES: "20971520",
      AUDIO_HORN_MAX_BYTES: "1048576",
      AUDIO_DISC_MAX_SECONDS: "420",
      AUDIO_HORN_MAX_SECONDS: "15",
      AUDIO_PACK_LIMIT_BYTES: "524288000",
    } as Env);
    expect(limits).toEqual({
      discMaxBytes: 20971520,
      discMaxSeconds: 420,
      hornMaxBytes: 1048576,
      hornMaxSeconds: 15,
      packLimitBytes: 524288000,
    });
  });
});

describe("validateOggVorbis", () => {
  it("parses valid Ogg Vorbis channels, sample rate, and duration", () => {
    const bytes = buildSyntheticOggVorbis({ channels: 1, sampleRate: 44100, durationSeconds: 12.5 });
    const parsed = validateOggVorbis(bytes, 1024 * 1024, 360, "Music disc");
    expect(parsed.channels).toBe(1);
    expect(parsed.sampleRate).toBe(44100);
    expect(parsed.durationSeconds).toBeCloseTo(12.5, 2);
  });

  it("rejects Ogg Opus streams", () => {
    const opusHeader = new Uint8Array(19);
    opusHeader.set(new TextEncoder().encode("OpusHead"), 0);
    const page0 = buildOggPage({ headerType: 0x02, granulePosition: 0n, payload: opusHeader });
    const page1 = buildOggPage({ headerType: 0x04, granulePosition: 48000n, sequence: 1, payload: new Uint8Array(32) });
    const combined = new Uint8Array(page0.length + page1.length);
    combined.set(page0, 0);
    combined.set(page1, page0.length);

    expect(() => validateOggVorbis(combined, 1024 * 1024, 360)).toThrow(HttpError);
    expect(() => validateOggVorbis(combined, 1024 * 1024, 360)).toThrow(/Opus/i);
  });

  it("rejects non-Ogg files", () => {
    const fakeMp3 = new TextEncoder().encode("ID3" + "x".repeat(80));
    expect(() => validateOggVorbis(fakeMp3, 1024 * 1024, 360)).toThrow(/Ogg container/i);
  });

  it("enforces configurable byte and duration caps", () => {
    const overHornDur = buildSyntheticOggVorbis({ durationSeconds: 10.5 });
    expect(() => validateOggVorbis(overHornDur, 512 * 1024, 10, "Goat horn")).toThrow(/exceeds 10s limit/i);

    const overDiscDur = buildSyntheticOggVorbis({ durationSeconds: 361 });
    expect(() => validateOggVorbis(overDiscDur, 10 * 1024 * 1024, 360, "Music disc")).toThrow(/exceeds 360s limit/i);

    const smallOk = buildSyntheticOggVorbis({ durationSeconds: 5 });
    expect(() => validateOggVorbis(smallOk, 60, 10, "Goat horn")).toThrow(/exceeds/i);
  });
});
