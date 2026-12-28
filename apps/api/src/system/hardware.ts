import { execFile } from 'node:child_process';
import os from 'node:os';

const available = (command: string) =>
  new Promise<boolean>((resolve) => {
    execFile(command, ['-version'], { timeout: 3000, windowsHide: true }, (error) => resolve(!error));
  });

let tools: Promise<[boolean, boolean]> | undefined;

export async function detectHardware() {
  tools ??= Promise.all([
    available(process.env.FFMPEG_PATH || 'ffmpeg'),
    available(process.env.FFPROBE_PATH || 'ffprobe'),
  ]);
  const [ffmpeg, ffprobe] = await tools;
  return {
    cpuCores: os.availableParallelism(),
    memoryTotalBytes: os.totalmem(),
    memoryFreeBytes: os.freemem(),
    ffmpeg,
    ffprobe,
    gpu: { available: false as const, reason: 'Detecção de GPU ainda não implementada.' },
  };
}
