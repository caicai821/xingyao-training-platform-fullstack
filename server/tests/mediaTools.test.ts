import { spawnSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  extractVideoFrames,
  prepareAudio,
  prepareImage,
  resolveFfmpegPath,
} from '../src/providers/mediaTools.js'

/** 用内置 ffmpeg 生成小型样本，验证转码与抽帧链路（不访问网络）。 */
describe('mediaTools（真实 ffmpeg）', () => {
  let dir = ''
  let ffmpegPath = ''

  const run = (...args: string[]) =>
    spawnSync(ffmpegPath, ['-hide_banner', '-y', ...args], { windowsHide: true })

  beforeAll(async () => {
    ffmpegPath = resolveFfmpegPath()
    dir = await mkdtemp(path.join(tmpdir(), 'xingyao-media-test-'))
    expect(
      run(
        '-f',
        'lavfi',
        '-i',
        'color=c=white:s=1200x800',
        '-frames:v',
        '1',
        path.join(dir, 'page.png'),
      ).status,
    ).toBe(0)
    expect(
      run(
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=2',
        '-ac',
        '2',
        '-ar',
        '44100',
        path.join(dir, 'voice.wav'),
      ).status,
    ).toBe(0)
    expect(
      run(
        '-f',
        'lavfi',
        '-i',
        'testsrc=size=320x240:rate=15',
        '-t',
        '1.5',
        '-c:v',
        'mpeg4',
        path.join(dir, 'motion.mp4'),
      ).status,
    ).toBe(0)
  }, 60_000)

  afterAll(async () => {
    if (dir) await rm(dir, { recursive: true, force: true })
  })

  it('手写图片转成 JPEG 并保持有效大小', async () => {
    const image = await prepareImage(path.join(dir, 'page.png'), 'image/png')
    expect(image.mimeType).toBe('image/jpeg')
    expect(image.bytes).toBeGreaterThan(0)
    expect(image.downscaled).toBe(true)
  })

  it('语音转成 16k 单声道 WAV 并解析时长', async () => {
    const audio = await prepareAudio(path.join(dir, 'voice.wav'))
    expect(audio.buffer.subarray(0, 4).toString('ascii')).toBe('RIFF')
    expect(audio.durationMs).toBeGreaterThan(1500)
    expect(audio.durationMs).toBeLessThan(4000)
    expect(audio.trimmed).toBe(false)
  })

  it('视频按时间抽帧并返回时长', async () => {
    const video = await extractVideoFrames(path.join(dir, 'motion.mp4'), 4)
    expect(video.frameCount).toBeGreaterThan(0)
    expect(video.durationMs).toBeGreaterThan(1000)
    expect(video.frames[0].mimeType).toBe('image/jpeg')
    expect(video.frames[0].buffer.byteLength).toBeGreaterThan(0)
  })
})
