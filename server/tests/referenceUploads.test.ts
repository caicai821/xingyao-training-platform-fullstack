import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { PrismaClient } from '@prisma/client'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { AppConfig } from '../src/config/env.js'
import { uploadReferenceImages } from '../src/services/referenceUploads.js'

describe('uploadReferenceImages', () => {
  let server: http.Server
  let baseUrl = ''
  let uploadDir = ''
  const prisma = {
    uploadFile: {
      findUnique: async () => ({
        id: 'img-1',
        originalName: 'ref.png',
        mimeType: 'image/png',
        storageKey: '2026/01/ref.png',
        size: 3,
      }),
    },
  } as unknown as PrismaClient

  beforeAll(async () => {
    uploadDir = await mkdtemp(path.join(os.tmpdir(), 'xingyao-ref-upload-'))
    await mkdir(path.join(uploadDir, '2026', '01'), { recursive: true })
    await writeFile(path.join(uploadDir, '2026', '01', 'ref.png'), Buffer.from([1, 2, 3]))

    server = http.createServer((request, response) => {
      const chunks: Buffer[] = []
      request.on('data', (chunk: Buffer) => chunks.push(chunk))
      request.on('end', () => {
        if (request.headers.authorization !== 'Bearer test-token') {
          response.writeHead(401, { 'content-type': 'application/json' })
          response.end('{}')
          return
        }
        if (request.method === 'POST' && request.url === '/api/v1/uploads?filename=ref.png') {
          response.writeHead(200, { 'content-type': 'application/json' })
          response.end(JSON.stringify({ uploadId: '0123456789abcdef.png' }))
          return
        }
        if (request.method !== 'POST' || request.url !== '/v1/assets') {
          response.writeHead(404, { 'content-type': 'application/json' })
          response.end('{}')
          return
        }
        response.writeHead(200, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ url: 'https://cdn.example.com/ref.png' }))
      })
    })
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve())
    })
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()))
    await rm(uploadDir, { recursive: true, force: true })
  })

  it('uploads a local reference image and returns the public URL', async () => {
    const config = {
      uploadDir,
      sceneReferenceUploadMode: 'url',
      sceneReferenceUploadUrl: `${baseUrl}/v1/assets`,
      sceneReferenceUploadToken: 'test-token',
      sceneReferenceUploadTimeoutMs: 5000,
    } as unknown as AppConfig

    await expect(uploadReferenceImages(prisma, config, ['img-1'])).resolves.toEqual([
      'https://cdn.example.com/ref.png',
    ])
  })

  it('uploads to the scene adapter and returns its private upload ID', async () => {
    const config = {
      uploadDir,
      sceneReferenceUploadMode: 'adapter',
      sceneProvider: { mode: 'real', url: `${baseUrl}/api/v1`, token: 'test-token' },
      sceneReferenceUploadTimeoutMs: 5000,
    } as AppConfig

    await expect(uploadReferenceImages(prisma, config, ['img-1'])).resolves.toEqual([
      '0123456789abcdef.png',
    ])
  })
})
