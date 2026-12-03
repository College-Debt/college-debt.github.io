import { AudioLimits, HttpError } from "./types";

export const DEFAULT_DISC_MAX_BYTES = 10 * 1024 * 1024;
export const DEFAULT_HORN_MAX_BYTES = 512 * 1024;
export const DEFAULT_DISC_MAX_SECONDS = 360;
export const DEFAULT_HORN_MAX_SECONDS = 10;
export const DEFAULT_PACK_LIMIT_BYTES = 250 * 1024 * 1024;

export interface ParsedOggVorbis {
  channels: number;
  sampleRate: number;
  durationSeconds: number;
  byteLength: number;
}

function parsePositiveIntEnv(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.floor(n);
}

/**
 * Read audio size and duration limits from Worker environment variables with safe defaults.
 */
export function getAudioLimits(env: Env): AudioLimits {
  return {
    discMaxBytes: parsePositiveIntEnv(env.AUDIO_DISC_MAX_BYTES, DEFAULT_DISC_MAX_BYTES),
    discMaxSeconds: parsePositiveIntEnv(env.AUDIO_DISC_MAX_SECONDS, DEFAULT_DISC_MAX_SECONDS),
    hornMaxBytes: parsePositiveIntEnv(env.AUDIO_HORN_MAX_BYTES, DEFAULT_HORN_MAX_BYTES),
    hornMaxSeconds: parsePositiveIntEnv(env.AUDIO_HORN_MAX_SECONDS, DEFAULT_HORN_MAX_SECONDS),
    packLimitBytes: parsePositiveIntEnv(env.AUDIO_PACK_LIMIT_BYTES, DEFAULT_PACK_LIMIT_BYTES),
  };
}

function formatByteLimit(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    const mb = bytes / (1024 * 1024);
    return `${Number.isInteger(mb) ? mb : mb.toFixed(1)} MB`;
  }
  const kb = Math.round(bytes / 1024);
  return `${kb} KB`;
}

/**
 * Validate an Ogg Vorbis stream, rejecting non-Vorbis codecs (including Ogg Opus) and enforcing byte/duration caps.
 */
export function validateOggVorbis(
  bytes: Uint8Array,
  maxBytes: number,
  maxSeconds: number,
  label = "Audio",
): ParsedOggVorbis {
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) {
    throw new HttpError(400, `${label} file is empty.`);
  }
  if (bytes.length > maxBytes) {
    throw new HttpError(400, `${label} exceeds ${formatByteLimit(maxBytes)} limit.`);
  }
  if (bytes.length < 58) {
    throw new HttpError(400, "Uploaded file is not a valid Ogg Vorbis audio stream.");
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 0;
  let pageCount = 0;
  let channels = 0;
  let sampleRate = 0;
  let streamSerial: number | null = null;
  let lastGranule = -1n;

  while (offset < bytes.length) {
    if (offset + 27 > bytes.length) {
      throw new HttpError(400, "Truncated Ogg page header.");
    }

    // "OggS"
    if (
      bytes[offset] !== 0x4f ||
      bytes[offset + 1] !== 0x67 ||
      bytes[offset + 2] !== 0x67 ||
      bytes[offset + 3] !== 0x53
    ) {
      throw new HttpError(400, "Uploaded file is not a valid Ogg container.");
    }

    const version = bytes[offset + 4];
    if (version !== 0) {
      throw new HttpError(400, `Unsupported Ogg stream version (${version}).`);
    }

    const headerType = bytes[offset + 5];
    const granulePosition = view.getBigInt64(offset + 6, true);
    const serial = view.getUint32(offset + 14, true);
    const numSegments = bytes[offset + 26];

    const segTableEnd = offset + 27 + numSegments;
    if (segTableEnd > bytes.length) {
      throw new HttpError(400, "Truncated Ogg segment table.");
    }

    let bodyLength = 0;
    for (let i = 0; i < numSegments; i++) {
      bodyLength += bytes[offset + 27 + i];
    }

    const bodyStart = segTableEnd;
    const bodyEnd = bodyStart + bodyLength;
    if (bodyEnd > bytes.length) {
      throw new HttpError(400, "Truncated Ogg page payload.");
    }

    if (pageCount === 0) {
      if ((headerType & 0x02) === 0) {
        throw new HttpError(400, "Missing Ogg beginning-of-stream marker.");
      }
      streamSerial = serial;

      // Reject Ogg Opus explicitly ("OpusHead")
      if (
        bodyLength >= 8 &&
        bytes[bodyStart] === 0x4f &&
        bytes[bodyStart + 1] === 0x70 &&
        bytes[bodyStart + 2] === 0x75 &&
        bytes[bodyStart + 3] === 0x73 &&
        bytes[bodyStart + 4] === 0x48 &&
        bytes[bodyStart + 5] === 0x65 &&
        bytes[bodyStart + 6] === 0x61 &&
        bytes[bodyStart + 7] === 0x64
      ) {
        throw new HttpError(400, "Ogg Opus is not supported by Minecraft Java Edition; encode as Ogg Vorbis.");
      }

      // Require Vorbis identification header: 0x01 + "vorbis"
      if (
        bodyLength < 30 ||
        bytes[bodyStart] !== 0x01 ||
        bytes[bodyStart + 1] !== 0x76 ||
        bytes[bodyStart + 2] !== 0x6f ||
        bytes[bodyStart + 3] !== 0x72 ||
        bytes[bodyStart + 4] !== 0x62 ||
        bytes[bodyStart + 5] !== 0x69 ||
        bytes[bodyStart + 6] !== 0x73
      ) {
        throw new HttpError(400, "Uploaded file must use the Ogg Vorbis codec.");
      }

      const vorbisVersion = view.getUint32(bodyStart + 7, true);
      if (vorbisVersion !== 0) {
        throw new HttpError(400, "Unsupported Vorbis version.");
      }

      channels = bytes[bodyStart + 11];
      sampleRate = view.getUint32(bodyStart + 12, true);

      if (channels < 1 || channels > 2) {
        throw new HttpError(400, "Audio must be mono or stereo (1–2 channels).");
      }
      if (sampleRate < 8000 || sampleRate > 96000) {
        throw new HttpError(400, `Unsupported audio sample rate (${sampleRate} Hz).`);
      }
    } else if (serial !== streamSerial) {
      throw new HttpError(400, "Multiplexed Ogg streams are not supported.");
    }

    if (granulePosition >= 0n) {
      if (lastGranule >= 0n && granulePosition < lastGranule) {
        throw new HttpError(400, "Invalid Ogg granule timeline.");
      }
      lastGranule = granulePosition;
    }

    pageCount++;
    offset = bodyEnd;
  }

  if (lastGranule <= 0n || sampleRate <= 0) {
    throw new HttpError(400, "Ogg Vorbis file contains no playable audio samples.");
  }

  const durationSeconds = Math.round((Number(lastGranule) / sampleRate) * 1000) / 1000;
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    throw new HttpError(400, "Could not determine audio duration.");
  }
  if (durationSeconds > maxSeconds + 0.05) {
    throw new HttpError(400, `${label} duration (${durationSeconds.toFixed(1)}s) exceeds ${maxSeconds}s limit.`);
  }

  return {
    channels,
    sampleRate,
    durationSeconds: Math.min(durationSeconds, maxSeconds),
    byteLength: bytes.length,
  };
}
