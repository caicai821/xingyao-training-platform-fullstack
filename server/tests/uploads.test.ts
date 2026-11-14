import { Readable } from 'node:stream'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { PrismaClient } from '@prisma/client'
import type { MultipartFile } from '@fastify/multipart'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { loadConfig, type AppConfig } from '../src/config/env.js'
import { detectMime, saveEvidenceUpload } from '../src/services/uploads.js'

const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
])
const HEIC_HEADER = Buffer.concat([Buffer.alloc(4), Buffer.from('ftypheic')])

function fakePart(buffer: Buffer, filename: string, mimetype: string): MultipartFile {
  const stream = Readable.from([buffer]) as unknown as MultipartFile['file']
  Object.assign(stream, { truncated: false })
  return {
    file: stream,
    filename,
    mimetype,
    fields: {},
    fieldname: 'file',
    encoding: '7bit',
    type: 'file',
  } as unknown as MultipartFile
}

describe('detectMime（上传内容魔数）', () => {
  it('识别允许的图片格式', () => {
    expect(detectMime(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('jpeg')
    expect(detectMime(PNG_SIGNATURE)).toBe('png')
    expect(detectMime(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP')]))).toBe('webp')
  })

  it('识别音频 / 视频容器', () => {
    expect(detectMime(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVE')]))).toBe('wav')
    expect(detectMime(Buffer.from('ID3'))).toBe('mp3')
    expect(detectMime(Buffer.concat([Buffer.alloc(4), Buffer.from('ftypisom')]))).toBe('mp4')
    expect(detectMime(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))).toBe('webm')
  })

  it('识别 iPhone HEIC/AVIF 并给出可提示的格式', () => {
    expect(detectMime(HEIC_HEADER)).toBe('heic')
    expect(detectMime(Buffer.concat([Buffer.alloc(4), Buffer.from('ftypmif1')]))).toBe('heic')
    expect(detectMime(Buffer.concat([Buffer.alloc(4), Buffer.from('ftypavif')]))).toBe('avif')
  })

  it('识别其他不支持格式与未知内容', () => {
    expect(detectMime(Buffer.from('GIF89a'))).toBe('gif')
    expect(detectMime(Buffer.from('BM'))).toBe('bmp')
    expect(detectMime(Buffer.from([0x49, 0x49, 0x2a, 0x00]))).toBe('tiff')
    expect(detectMime(Buffer.from('%PDF-1.7'))).toBe('pdf')
    expect(detectMime(Buffer.from('<html>not an image</html>'))).toBeNull()
    expect(detectMime(Buffer.alloc(0))).toBeNull()
  })
})

describe('saveEvidenceUpload（以真实内容为准）', () => {
  let dir = ''
  let config: AppConfig

  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'xingyao-upload-test-'))
    config = loadConfig({
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/test',
      NODE_ENV: 'test',
      UPLOAD_DIR: dir,
      GUARDIAN_CONSENT_REQUIRED: 'true',
    })
  })

  afterAll(async () => {
    if (dir) await rm(dir, { recursive: true, force: true })
  })

  function fakePrisma(records: Array<Record<string, unknown>>): PrismaClient {
    return {
      uploadFile: {
        create: async ({ data }: { data: Record<string, unknown> }) => {
          records.push(data)
          return { id: `file-${records.length}`, ...data }
        },
      },
    } as unknown as PrismaClient
  }

  it('PNG 内容被声明为 JPG 时按真实格式接收', async () => {
    const records: Array<Record<string, unknown>> = []
    const file = await saveEvidenceUpload(
      fakePrisma(records),
      config,
      'actor-1',
      fakePart(Buffer.concat([PNG_SIGNATURE, Buffer.alloc(32)]), 'page.jpg', 'image/jpeg'),
      { guardianConsent: true },
    )
    expect(file.mimeType).toBe('image/png')
    expect(String(file.storageKey)).toMatch(/\.png$/)
  })

  it('HEIC 照片给出明确的格式提示', async () => {
    const records: Array<Record<string, unknown>> = []
    await expect(
      saveEvidenceUpload(
        fakePrisma(records),
        config,
        'actor-1',
        fakePart(Buffer.concat([HEIC_HEADER, Buffer.alloc(32)]), 'IMG_0001.jpg', 'image/jpeg'),
        { guardianConsent: true },
      ),
    ).rejects.toThrow(/HEIC\/HEIF/)
    expect(records).toHaveLength(0)
  })
})
