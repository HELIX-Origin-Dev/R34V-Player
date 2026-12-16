/**
 * FFmpeg service — libraries only, built in (no CLI binary, no downloads).
 *
 * Route (decided 2026-12-15, see HANDOFF §4.1): `node-av` pinned to the
 * **full variant** (`node-av@npm:node-av@7.1.0`, FFmpeg statically
 * linked into the N-API prebuild, Electron-ABI compatible) — chosen for
 * maximum codec/encoder support: the full build ships libx264/libx265
 * software encoders alongside hardware H.264 (NVENC/QSV/AMF/
 * VideoToolbox via `hardware:'auto'` in `FMP4Stream`, with software
 * negotiation as the fallback when no GPU encoder exists). Licence of
 * the shipped FFmpeg build is GPL-3.0-or-later (plus FDK-AAC terms in
 * the platform package) — accepted deliberately for the support gain;
 * a clean machine still needs nothing installed and no PATH lookup.
 *  - Decoding (HEVC/VP9/AV1 included), stream-copy remux, and probing are
 *    unaffected.
 *  - No prebuilds exist for Windows x86 or Linux armv7l: there the module
 *    fails to load, `isAvailable()` is false, and playback/downloads use
 *    the direct path only.
 *
 * The binding is imported lazily and cached: importing this file never
 * crashes an install without a matching prebuild, and startup never
 * waits on it. MPIStream/Demuxer run on libuv/N-API threads, never the
 * UI thread.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import type { ProbeResult } from 'node-av';

export interface FfmpegProbe {
  container: string | null;
  videoCodec: string | null;
  audioCodec: string | null;
  durationSec: number | null;
}

export type PlaybackDecision = 'direct' | 'transcode';

/**
 * Chromium's <video> (via the r34v-media proxy) reliably plays H.264 +
 * AAC/MP3 in MP4. Anything else (HEVC, VP9/AV1-in-MP4, AC-3 audio) is a
 * transcode candidate; everything else streams directly with the
 * sequential-buffer path. Conservative by design: transcode failures fall
 * back to direct, and some platforms decode HEVC natively anyway.
 */
export function decidePlayback(probe: FfmpegProbe): PlaybackDecision {
  if (!probe.videoCodec) return 'direct';
  const videoOk = probe.videoCodec === 'h264';
  const audio = probe.audioCodec ?? '';
  const audioOk = audio === '' || audio === 'aac' || audio === 'mp3';
  return videoOk && audioOk ? 'direct' : 'transcode';
}

type NodeAvModule = typeof import('node-av');

let modulePromise: Promise<NodeAvModule> | null = null;

/** Load (once) the node-av binding; rejects where no prebuild exists. */
export function loadNodeAv(): Promise<NodeAvModule> {
  if (!modulePromise) {
    modulePromise = import('node-av').catch((err: unknown) => {
      modulePromise = null; // allow a later retry after e.g. a transient failure
      throw err;
    });
  }
  return modulePromise;
}

/**
 * ProbeResult.codec is the *decoder* name node-av selected, which is not
 * always the canonical codec name (AV1 demuxes as `libdav1d`). Map the
 * known aliases so `decidePlayback` compares like with like.
 */
const CODEC_ALIASES: Record<string, string> = {
  libdav1d: 'av1',
  av1: 'av1',
  h264: 'h264',
  hevc: 'hevc',
  vp9: 'vp9',
  vp8: 'vp8',
  aac: 'aac',
  ac3: 'ac3',
  eac3: 'eac3',
  mp3: 'mp3',
  opus: 'opus',
};

function normaliseCodecName(codec: string | undefined | null): string | null {
  if (!codec) return null;
  const lower = codec.toLowerCase();
  return CODEC_ALIASES[lower] ?? lower;
}

/** HTTP protocol options for Demuxer/probe from our header set. */
function httpOptions(headers?: Record<string, string>): Record<string, string> {
  const opts: Record<string, string> = { rw_timeout: '15000000' };
  const ua = headers?.['User-Agent'];
  if (ua) opts.user_agent = ua;
  const referer = headers?.Referer ?? headers?.referer;
  if (referer) opts.referer = referer;
  const cookie = headers?.Cookie ?? headers?.cookie;
  if (cookie) opts.headers = `Cookie: ${cookie}\r\n`;
  return opts;
}

export interface TranscodeRequest {
  inputUrl: string;
  headers?: Record<string, string>;
  outputFile: string;
  signal?: AbortSignal;
}

/** Encoder names whose presence the transcode ladder cares about. */
export const ENCODER_CANDIDATES = [
  'h264_nvenc',
  'h264_qsv',
  'h264_amf',
  'h264_videotoolbox',
  'libx264',
  'libx265',
  'libsvtav1',
  'libvpx-vp9',
  'aac',
] as const;

export class FfmpegService {
  /** True when the prebuilt binding loads on this platform/arch. */
  async isAvailable(): Promise<boolean> {
    try {
      await loadNodeAv();
      return true;
    } catch {
      return false;
    }
  }

  /** Which ladder encoders this build actually ships (diagnostics/UI). */
  async availableEncoders(): Promise<string[]> {
    try {
      const av = await loadNodeAv();
      return ENCODER_CANDIDATES.filter((name) => {
        try {
          return av.Codec.findEncoderByName(name as never) !== null;
        } catch {
          return false;
        }
      });
    } catch {
      return [];
    }
  }

  /** Probe a URL/buffer's streams without decoding media. Null on failure. */
  async probe(input: string | Buffer, headers?: Record<string, string>): Promise<FfmpegProbe | null> {
    try {
      const av = await loadNodeAv();
      const options = { options: httpOptions(headers) } as unknown as Parameters<typeof av.probe>[1];
      const info: ProbeResult = await av.probe(input, options);
      return {
        container: info.format || null,
        videoCodec: info.video ? normaliseCodecName(info.video.codec) : null,
        audioCodec: info.audio ? normaliseCodecName(info.audio.codec) : null,
        durationSec: info.duration && info.duration > 0 ? info.duration : null,
      };
    } catch {
      return null;
    }
  }

  /**
   * Transcode a remote rendition to a fragmented MP4 file (playable while
   * encoding, seekable as it grows). Uses `FMP4Stream` codec negotiation:
   * supported H.264/AAC passes through, everything else encodes — H.264
   * via hardware when `hardware:'auto'` finds one, else the full build's
   * libx264 software encoder. Throws only when no usable encoder exists
   * at all, so callers fall back to the direct buffer path.
   */
  async transcodeToFragmentedMp4(req: TranscodeRequest): Promise<void> {
    const av = await loadNodeAv();
    const out = fs.createWriteStream(req.outputFile, { flags: 'w' });

    let stream: ReturnType<typeof av.FMP4Stream.create> | null = null;
    let streamError: Error | undefined;
    const onAbort = () => {
      void stream?.stop().catch(() => undefined);
    };
    try {
      stream = av.FMP4Stream.create(req.inputUrl, {
        supportedCodecs: 'avc1.640029,mp4a.40.2',
        hardware: 'auto',
        signal: req.signal,
        inputOptions: { options: httpOptions(req.headers) } as never,
        onClose: (error?: Error) => {
          streamError = error;
        },
      });
      req.signal?.addEventListener('abort', onAbort, { once: true });

      await stream.start();
      // Chunk mode (default): fragments() yields every chunk as-is,
      // including the init segment — writing them in order produces the
      // fragmented MP4 file, playable as it grows.
      for await (const fragment of stream.fragments()) {
        if (req.signal?.aborted) break;
        if (!out.write(fragment.data)) {
          await new Promise<void>((r) => out.once('drain', () => r()));
        }
      }
      if (streamError && !req.signal?.aborted) throw streamError;
    } finally {
      req.signal?.removeEventListener('abort', onAbort);
      await new Promise<void>((resolve) => out.end(() => resolve()));
      if (stream) await stream.stop().catch(() => undefined);
    }
  }

  /**
   * Stream-copy remux into a fresh MP4 container (no re-encode). The
   * mp4 muxer writes moov according to its own pass layout; callers
   * verify with `isMp4Faststart` when seek behaviour matters.
   */
  async remuxFaststart(inputFile: string, outputFile: string): Promise<boolean> {
    const av = await loadNodeAv().catch(() => null);
    if (!av) return false;
    let demuxer: Awaited<ReturnType<typeof av.Demuxer.open>> | null = null;
    let muxer: Awaited<ReturnType<typeof av.Muxer.open>> | null = null;
    try {
      demuxer = await av.Demuxer.open(inputFile);
      muxer = await av.Muxer.open(outputFile, {
        input: demuxer,
        options: { movflags: '+faststart' },
      } as never);
      const indexByStream = new Map<number, number>();
      for (const stream of demuxer.streams) {
        indexByStream.set(stream.index, muxer.addStream(stream));
      }
      for await (const packet of demuxer.packets()) {
        if (!packet) continue;
        const outIndex = indexByStream.get(packet.streamIndex);
        if (outIndex === undefined) continue;
        await muxer.writePacket(packet, outIndex);
      }
      return true;
    } catch {
      await fsp.unlink(outputFile).catch(() => undefined);
      return false;
    } finally {
      await muxer?.close().catch(() => undefined);
      await demuxer?.close().catch(() => undefined);
    }
  }

  /**
   * True when the MP4 `moov` box precedes `mdat` (progressive playback
   * can start immediately); false when `mdat` comes first; null when the
   * file is unreadable or neither box is found in the top-level scan.
   */
  static async isMp4Faststart(filePath: string): Promise<boolean | null> {
    let handle: fsp.FileHandle | null = null;
    try {
      handle = await fsp.open(filePath, 'r');
      const stat = await handle.stat();
      let offset = 0;
      let seenMoov = false;
      while (offset + 8 <= stat.size) {
        const header = Buffer.alloc(16);
        const { bytesRead } = await handle.read(header, 0, 16, offset);
        if (bytesRead < 8) break;
        let size = header.readUInt32BE(0);
        const type = header.toString('ascii', 4, 8);
        let headerLen = 8;
        if (size === 1) {
          size = Number(header.readBigUInt64BE(8));
          headerLen = 16;
        } else if (size === 0) {
          size = stat.size - offset;
        }
        if (size < headerLen) return null;
        if (type === 'moov') seenMoov = true;
        if (type === 'mdat') return seenMoov;
        offset += size;
      }
      return seenMoov ? true : null;
    } catch {
      return null;
    } finally {
      await handle?.close().catch(() => undefined);
    }
  }
}
