import { randomUUID } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import type { PrismaClient } from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Providers } from '../src/providers/index.js'
import { stageSceneLibraryFiles } from '../src/services/sceneLibraryFiles.js'
import { authHeaders, createApp, createPrisma, login, resetDatabase, seedUsers, tinyPng } from './helpers.js'

const source = fileURLToPath(new URL('../../public/scenes/classroom-3dgs-01/scene.spz', import.meta.url))
const prefix = '/api/v1/scene-assets'
const scenePath = '/scenes/classroom-3dgs-01/scene.spz'
const metadata = {
  name: '课堂观察',
  category: '小学课堂',
  presentElements: ['黑板', '桌子'],
  absentElements: ['闪烁灯光'],
  lighting: ['柔和自然光'],
  interactions: ['观看', '环视'],
  complexity: '简洁',
}

describe('已有场景', () => {
  let app: FastifyInstance
  let prisma: PrismaClient
  let providers: Providers
  let uploadDir: string
  let admin: Record<string, string>
  let guide: Record<string, string>

  beforeAll(async () => {
    uploadDir = await mkdtemp(path.join(os.tmpdir(), 'xingyao-scene-library-'))
    prisma = createPrisma()
    await resetDatabase(prisma)
    await seedUsers(prisma)
    const created = await createApp(prisma, { UPLOAD_DIR: uploadDir })
    app = created.app
    providers = created.providers
    admin = authHeaders(await login(app))
    guide = authHeaders(await login(app, 'guide'))
  })

  afterAll(async () => {
    await app?.close()
    await prisma?.$disconnect()
    if (uploadDir) await rm(uploadDir, { recursive: true, force: true })
  })

  async function asset(name: string, description: string, representation = '3dgs', file: string | null = scenePath, sceneConfig = {}) {
    const task = await prisma.sceneTask.create({
      data: { code: randomUUID(), sourceType: 'SCRIPT', sceneName: name, sceneConfig, status: 'SUCCEEDED' },
    })
    return prisma.sceneAsset.create({
      data: {
        taskId: task.id, name, description, previewSeed: 'fixture', sourceType: 'SCRIPT', isDemo: false, representation,
        sceneFileUrl: file, planJson: { sceneRotation: [0, 0, Math.PI] },
      },
    })
  }

  function administer(id: string, action: string, expectedUpdatedAt: Date | string, fields?: object) {
    return app.inject({
      method: 'PATCH', url: `${prefix}/${id}/library`, headers: admin,
      payload: { action, expectedUpdatedAt, metadata: fields },
    })
  }

  function search(payload: object) {
    return app.inject({ method: 'POST', url: `${prefix}/search`, headers: guide, payload })
  }

  it('拒绝缺少点数据或 gzip 尾部的 SPZ 文件', async () => {
    const data = Buffer.alloc(16 + 19)
    data.write('NGSP')
    data.writeUInt32LE(2, 4)
    data.writeUInt32LE(1, 8)
    const sourcePath = path.join(uploadDir, 'incomplete.spz')
    await writeFile(sourcePath, gzipSync(data.subarray(0, 16)))
    await expect(stageSceneLibraryFiles(uploadDir, 'invalid', sourcePath)).rejects.toThrow('受支持的 SPZ')
    await writeFile(sourcePath, gzipSync(data).subarray(0, -8))
    await expect(stageSceneLibraryFiles(uploadDir, 'invalid', sourcePath)).rejects.toThrow('受支持的 SPZ')
    await writeFile(sourcePath, gzipSync(data))
    await expect(stageSceneLibraryFiles(uploadDir, 'valid', sourcePath)).resolves.toBeUndefined()
  })

  it('可选条件、口语和部分吻合都能查找场景，保持上架资源校验', async () => {
    const first = await asset('教室甲', '安静课堂，墙上有黑板。', '3dgs', scenePath, {
      sensoryPrefs: ['降低背景噪音'], visualStyle: ['低饱和'], keyElements: ['感官玩具'], avoidElements: ['积木'],
    })
    const second = await asset('教室乙', '明亮教室，显示进度 50% 与 A_B。')
    const previewOnly = await asset('普通预览', '虚拟商店，货架上有商品。', 'panorama', null)
    const unstaged = await asset('缺失文件', '场景文件待补充。', '3dgs', '/scenes/missing/scene.spz')
    const thumbnail = path.join(uploadDir, 'thumbnail.png')
    await writeFile(thumbnail, tinyPng)
    await stageSceneLibraryFiles(uploadDir, second.id, source, thumbnail)

    expect((await search({})).json().data).toEqual([])
    expect((await search({ keywords: ['不存在的词'] })).json().data).toEqual([])
    expect((await search({ keywords: ['虚拟商', '不存在的词'] })).json().data[0].id).toBe(previewOnly.id)
    const preferences = await search({ keywords: ['低饱和配色', '感官玩具', '积木'] })
    expect(preferences.json().data[0]).toMatchObject({ id: first.id, matchedKeywords: ['低饱和配色', '感官玩具'] })
    expect((await administer(previewOnly.id, 'publish', previewOnly.updatedAt, metadata)).statusCode).toBe(409)
    expect((await administer(unstaged.id, 'publish', unstaged.updatedAt, metadata)).statusCode).toBe(409)
    expect((await administer(first.id, 'publish', first.updatedAt, { ...metadata, absentElements: ['黑板'] })).statusCode).toBe(400)
    expect((await app.inject({ method: 'GET', url: `${prefix}/${first.id}/library`, headers: guide })).statusCode).toBe(403)
    expect((await administer(first.id, 'publish', first.updatedAt, metadata)).statusCode).toBe(200)
    expect((await administer(second.id, 'publish', second.updatedAt, {
      ...metadata, name: '窗边阅读区', category: '阅读空间', lighting: ['明亮'], presentElements: ['书架', '椅子'],
    })).statusCode).toBe(200)

    const options = await app.inject({ method: 'GET', url: `${prefix}/search-options`, headers: guide })
    expect(options.statusCode).toBe(200)
    const groups = options.json().data as { title: string; options: string[] }[]
    expect(groups.find((group) => group.title === '场景空间')?.options).toContain('阅读空间')
    expect(groups.find((group) => group.title === '场景物品')?.options).toContain('书架')
    expect(groups.find((group) => group.title === '感官偏好')?.options).toContain('柔和光照')
    expect(groups.flatMap((group) => group.options)).not.toContain('低饱和配色')
    for (const group of groups) {
      for (const keyword of group.options) {
        expect((await search({ keywords: [keyword] })).json().data.length).toBeGreaterThan(0)
      }
    }

    const related = await search({ query: '我想找个亮堂的读书角，里面有书柜' })
    expect(related.json().data[0]).toMatchObject({
      id: second.id, matchedKeywords: expect.arrayContaining(['明亮', '阅读空间', '书架']),
    })
    const firstOnly = await search({ keywords: ['教学空间', '黑板', '不存在的词'] })
    expect(firstOnly.json().data[0]).toMatchObject({ id: first.id })
    const secondFirst = await search({ keywords: ['教学空间', '明亮', '书架', '不存在的词'] })
    expect(secondFirst.json().data[0]).toMatchObject({ id: second.id })
    expect((await search({ query: '不要有书架' })).json().data).toEqual([])

    const query = { keywords: [' 课堂 ', '商店', '不存在的词'] }
    const response = await search(query)
    expect(response.statusCode).toBe(200)
    const results = response.json().data
    expect(results).toHaveLength(3)
    expect(results).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: first.id, matchedKeywords: ['教室'], scene: expect.objectContaining({ version: 1 }) }),
      { id: previewOnly.id, name: '普通预览', sceneType: '', description: '虚拟商店，货架上有商品。', matchedKeywords: ['商店'] },
    ]))

    for (const keyword of ['%', '_', 'a_b']) {
      const literal = (await search({ keywords: [keyword] })).json().data
      expect(literal).toHaveLength(1)
      expect(literal[0]).toMatchObject({ id: second.id, matchedKeywords: [keyword] })
      expect(literal[0].scene.sceneRotation).toEqual([0, 0, Math.PI])
      expect((await app.inject({ url: `/api/v1${literal[0].scene.thumbnailPath}`, headers: guide })).rawPayload).toEqual(tinyPng)
    }

    const archive = await app.inject({ method: 'POST', url: `${prefix}/${first.id}/archive`, headers: admin })
    expect(archive.statusCode).toBe(200)
    expect((await search(query)).json().data.map((item: { id: string }) => item.id)).toEqual(expect.arrayContaining([second.id, previewOnly.id]))
  })

  it('选用和重开实际文件，隔离生成服务、权限、旧版本与重复提交', async () => {
    const scene = await asset('共有教室', '选用测试专用资产。')
    const publication = await administer(scene.id, 'publish', scene.updatedAt, metadata)
    expect(publication.statusCode).toBe(200)
    const adminActor = await prisma.user.findUniqueOrThrow({ where: { username: 'admin' } })
    const draft = await prisma.sceneTask.create({
      data: { code: randomUUID(), sourceType: 'TEXT', sceneName: '任务草稿', sceneConfig: {}, createdById: adminActor.id },
    })
    const provider = vi.spyOn(providers.scene, 'submit').mockRejectedValue(new Error('Provider 离线'))
    try {
      const request = { version: 1, requestId: randomUUID(), sceneTaskId: draft.id, description: '练习前查看' }
      const select = (headers: Record<string, string>, payload: object = request) =>
        app.inject({ method: 'POST', url: `${prefix}/${scene.id}/select`, headers, payload })
      expect((await select(guide)).statusCode).toBe(403)
      await prisma.sceneTask.update({ where: { id: draft.id }, data: { sceneConfig: { avoidElements: ['未核验物品'] } } })
      expect((await select(admin)).statusCode).toBe(409)
      await prisma.sceneTask.update({ where: { id: draft.id }, data: { sceneConfig: {} } })
      const chosen = await Promise.all([select(admin), select(admin)])
      expect(chosen.map((result) => result.statusCode)).toEqual([201, 201])
      const selection = chosen[0].json().data
      expect(chosen[1].json().data.id).toBe(selection.id)
      expect(await prisma.sceneAssetSelection.count({ where: { assetId: scene.id } })).toBe(1)
      expect((await prisma.sceneTask.findUniqueOrThrow({ where: { id: draft.id } })).status).toBe('DRAFT')
      expect((await select(admin, { ...request, description: '另一次' })).statusCode).toBe(409)
      const url = `/api/v1/scene-asset-selections/${selection.id}`
      expect((await app.inject({ url, headers: guide })).statusCode).toBe(404)
      const list = await app.inject({ url: `/api/v1/scene-asset-selections?taskId=${draft.id}`, headers: admin })
      expect(list.json().data[0].id).toBe(selection.id)
      const loaded = await app.inject({ url, headers: admin })
      expect(loaded.json().data).toMatchObject({ sceneTaskId: draft.id, version: 1, description: '练习前查看' })
      const content = `/api/v1${loaded.json().data.scene.scenePath}`
      expect((await app.inject({ url: content })).statusCode).toBe(401)
      const file = await app.inject({ url: content, headers: admin })
      expect(file.statusCode).toBe(200)
      expect(file.rawPayload.subarray(0, 3)).toEqual(Buffer.from([0x1f, 0x8b, 0x08]))
      const next = await administer(scene.id, 'publish', publication.json().data.updatedAt, metadata)
      expect(next.json().data.version).toBe(2)
      expect((await app.inject({ url, headers: admin })).statusCode).toBe(409)
      expect((await app.inject({ url: content, headers: admin })).statusCode).toBe(409)
      const published = await prisma.sceneAsset.findUniqueOrThrow({ where: { id: scene.id } })
      await rm(path.join(uploadDir, 'scene-library', scene.id, '2', published.libraryResourceKey!, 'scene.spz'))
      const missing = (await search({ keywords: ['选用测试'] })).json().data
      expect(missing).toHaveLength(1)
      expect(missing[0].id).toBe(scene.id)
      expect(missing[0].scene).toBeUndefined()
      expect((await select(admin, { ...request, version: 2, requestId: randomUUID() })).statusCode).toBe(409)
      expect(provider).not.toHaveBeenCalled()
    } finally {
      provider.mockRestore()
    }
  })
})
