import type { PrismaClient } from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import {
  createEmptyBciContent,
  createEmptyFnirsContent,
  type BciRecordContent,
  type FnirsReportContent,
} from '../src/config/neuro.js'
import { createSignedContentUrl } from '../src/services/uploads.js'
import { notifyNeuroRecordChanged } from '../src/services/neuroScoring.js'
import type { AppConfig } from '../src/config/env.js'
import {
  authHeaders,
  createApp,
  createPrisma,
  login,
  resetDatabase,
  seedUsers,
  testDatabaseUrl,
} from './helpers.js'

function multipartWithFields(
  fields: Record<string, string>,
  content: Buffer,
  filename: string,
  mimeType: string,
): { payload: Buffer; contentType: string } {
  const boundary = '----neuro-test-boundary'
  const chunks: Buffer[] = []
  for (const [name, value] of Object.entries(fields)) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
      ),
    )
  }
  chunks.push(
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${mimeType}\r\n\r\n`,
    ),
  )
  chunks.push(content)
  chunks.push(Buffer.from(`\r\n--${boundary}--\r\n`))
  return {
    payload: Buffer.concat(chunks),
    contentType: `multipart/form-data; boundary=${boundary}`,
  }
}

const minimalPdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n')

function fnirsContent(): FnirsReportContent {
  const content = createEmptyFnirsContent()
  content.snapshot.diagnosis = '中度ASD'
  content.snapshot.severity = '中度'
  content.snapshot.dataQuality = '优'
  content.snapshot.scales = [
    { name: 'CARS', value: '33', unit: '分', note: '' },
    { name: 'ADOS 社交分', value: '21', unit: '', note: '' },
  ]
  content.evaluation.items = [
    { findingKey: 'fnirs.binding.actionPerception', label: '动作-知觉绑定（MNS）', grade: 'moderate', group: 'ASD 绑定维度', note: '' },
    { findingKey: 'fnirs.binding.social', label: '社会绑定', grade: 'moderate', group: 'ASD 绑定维度', note: '' },
    { findingKey: 'fnirs.binding.visualFeature', label: '视觉特征绑定', grade: 'mild', group: 'ASD 绑定维度', note: '' },
    { findingKey: '', label: '机构自定义观察项', grade: 'mild', group: '', note: '' },
  ]
  content.evaluation.summary = '动作-知觉绑定与社会绑定为中度缺陷。'
  content.modules = [
    {
      name: '动作-知觉绑定（MNS）',
      paradigm: '物体操作模仿',
      grade: 'moderate',
      priority: 'P2',
      included: true,
      frequency: '2次/周',
      startLevel: 'Level 2',
      targets: ['IFG(BA44)', 'IPL(BA40)'],
      abnormalities: ['IFG(BA44/45)激活轻度减弱'],
      goals: { short: '4周内在辅助下正确率达到60%', mid: '8周内正确率达到80%', long: '16周内完成两个级别进阶' },
      startTask: 'L2 物体操作模仿',
      progression: ['L2 物体操作模仿', 'L3 动作观察训练'],
      supportLevel: '示范辅助/手势提示',
      peerStrategy: '简化 PEER（P-E-R）',
      durationNote: '',
      note: '',
    },
  ]
  content.nftPlan.included = true
  content.nftPlan.targets = [{ target: '靶点1', brainRegion: 'IFG(BA44)', rationale: '动作-知觉绑定缺陷' }]
  content.nftPlan.sessionDuration = '20分钟'
  content.nftPlan.frequency = '2次/周'
  content.nftPlan.cycle = '8周/周期'
  return content
}

function bciContent(): BciRecordContent {
  const content = createEmptyBciContent()
  content.training.paradigm = '注意力神经反馈训练'
  content.training.target = '维持任务态注意力'
  content.training.duration = '20分钟'
  content.training.frequency = '3次/周'
  content.training.completion = '完成全部训练轮次'
  content.training.conclusion = '训练过程中配合良好。'
  content.metrics = [
    { findingKey: '', name: '任务完成率', valueType: 'number', value: '86.5', unit: '%', note: '' },
    { findingKey: 'bci.custom.attention', name: '注意力稳定指数', valueType: 'number', value: '72', unit: '', note: '机构自定义指标' },
    { findingKey: '', name: '训练表现', valueType: 'text', value: '后半程更稳定', unit: '', note: '' },
    { findingKey: '', name: '待补录指标', valueType: 'number', value: '', unit: '', note: '' },
  ]
  return content
}

describe('神经评估与训练记录（近红外 / 脑机接口）', () => {
  let prisma: PrismaClient
  let app: FastifyInstance
  let config: AppConfig
  let cookie: string
  let learnerId: string
  let pdfFileId: string

  beforeAll(async () => {
    prisma = createPrisma(testDatabaseUrl())
    const built = await createApp(prisma)
    app = built.app
    config = built.config
  })

  afterAll(async () => {
    await app.close()
    await prisma.$disconnect()
  })

  beforeEach(async () => {
    await resetDatabase(prisma)
    await seedUsers(prisma)
    cookie = await login(app)
    const learner = await prisma.learner.create({
      data: {
        code: 'XS-NEURO-001',
        name: '林小满',
        ageGroup: '6-8 岁',
      },
    })
    learnerId = learner.id
    const upload = multipartWithFields(
      { purpose: 'NEURO_REPORT', guardianConsent: 'true' },
      minimalPdf,
      '近红外评估报告.pdf',
      'application/pdf',
    )
    const uploaded = await app.inject({
      method: 'POST',
      url: '/api/v1/uploads',
      headers: { ...authHeaders(cookie), 'content-type': upload.contentType },
      payload: upload.payload,
    })
    expect(uploaded.statusCode).toBe(201)
    pdfFileId = uploaded.json().data.id
  })

  it('指标目录已内置 ASD 五项绑定与 ADHD 七项范式', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/neuro/finding-definitions?modality=fnirs',
      headers: authHeaders(cookie),
    })
    expect(response.statusCode).toBe(200)
    const items = response.json().data as Array<{ key: string; groupLabel: string }>
    expect(items).toHaveLength(12)
    expect(items.filter((item) => item.groupLabel === 'ASD 绑定维度')).toHaveLength(5)
    expect(items.filter((item) => item.groupLabel === 'ADHD 评估范式')).toHaveLength(7)
    expect(items.some((item) => item.key === 'fnirs.binding.actionPerception')).toBe(true)
  })

  it('报告原件仅允许登录会话读取，通用短期签名链接不可访问', async () => {
    const withSession = await app.inject({
      method: 'GET',
      url: `/api/v1/uploads/${pdfFileId}/content`,
      headers: authHeaders(cookie),
    })
    expect(withSession.statusCode).toBe(200)
    expect(withSession.headers['content-type']).toContain('application/pdf')

    const anonymous = await app.inject({
      method: 'GET',
      url: `/api/v1/uploads/${pdfFileId}/content`,
    })
    expect(anonymous.statusCode).toBe(401)

    const signedUrl = createSignedContentUrl(config, pdfFileId)
    const signedPath = new URL(signedUrl).pathname + new URL(signedUrl).search
    const signed = await app.inject({ method: 'GET', url: signedPath })
    expect(signed.statusCode).toBe(401)
  })

  it('近红外报告：草稿 → 生效 → 更正 → 作废，发现项与版本完整且不写评分证据', async () => {
    const content = fnirsContent()
    const created = await app.inject({
      method: 'POST',
      url: `/api/v1/learners/${learnerId}/neuro-records`,
      headers: authHeaders(cookie),
      payload: {
        modality: 'fnirs',
        reportDate: '2026-12-18',
        title: '',
        institutionName: '星禾儿童康复中心',
        sourceFileId: pdfFileId,
        content,
      },
    })
    expect(created.statusCode).toBe(201)
    const draft = created.json().data
    expect(draft.status).toBe('draft')
    expect(draft.title).toBe('近红外神经功能评估与个性化训练方案')
    expect(draft.reportDate).toBe('2026-12-18')
    expect(draft.summary).toContain('中度ASD')
    expect(draft.summary).toContain('纳入 1 个训练模块')
    expect(draft.findings).toHaveLength(4)
    expect(draft.findings[0]).toMatchObject({
      findingKey: 'fnirs.binding.actionPerception',
      grade: 'moderate',
      mapped: true,
    })
    const customFinding = draft.findings.find((item: { label: string }) => item.label === '机构自定义观察项')
    expect(customFinding.findingKey).toMatch(/^fnirs\.custom\./)
    expect(customFinding.mapped).toBe(false)

    const activated = await app.inject({
      method: 'POST',
      url: `/api/v1/neuro-records/${draft.id}/activate`,
      headers: authHeaders(cookie),
    })
    expect(activated.statusCode).toBe(200)
    expect(activated.json().data.status).toBe('active')
    expect(activated.json().data.revision).toBe(1)

    // 重复生效幂等，不重复增加版本
    const activatedAgain = await app.inject({
      method: 'POST',
      url: `/api/v1/neuro-records/${draft.id}/activate`,
      headers: authHeaders(cookie),
    })
    expect(activatedAgain.statusCode).toBe(200)
    expect(activatedAgain.json().data.revision).toBe(1)

    const revisedContent = structuredClone(content)
    revisedContent.evaluation.items[0].grade = 'mild'
    const revised = await app.inject({
      method: 'PATCH',
      url: `/api/v1/neuro-records/${draft.id}`,
      headers: authHeaders(cookie),
      payload: { content: revisedContent },
    })
    expect(revised.statusCode).toBe(200)
    expect(revised.json().data.revision).toBe(2)
    expect(revised.json().data.findings[0].grade).toBe('mild')

    const revisions = await prisma.neuroRecordRevision.findMany({
      where: { recordId: draft.id },
      orderBy: { revision: 'asc' },
    })
    expect(revisions.map((item) => item.action)).toEqual(['activate', 'revise'])
    expect((revisions[0].snapshot as { content: FnirsReportContent }).content.evaluation.items[0].grade).toBe('moderate')

    const voided = await app.inject({
      method: 'POST',
      url: `/api/v1/neuro-records/${draft.id}/void`,
      headers: authHeaders(cookie),
      payload: { reason: '机构更正报告' },
    })
    expect(voided.statusCode).toBe(200)
    expect(voided.json().data.status).toBe('void')

    const list = await app.inject({
      method: 'GET',
      url: `/api/v1/learners/${learnerId}/neuro-records?modality=fnirs`,
      headers: authHeaders(cookie),
    })
    expect(list.statusCode).toBe(200)
    expect(list.json().data).toHaveLength(0)

    const detail = await app.inject({
      method: 'GET',
      url: `/api/v1/neuro-records/${draft.id}`,
      headers: authHeaders(cookie),
    })
    expect(detail.statusCode).toBe(200)
    expect(detail.json().data.status).toBe('void')
    expect(detail.json().data.voidReason).toBe('机构更正报告')

    const editVoided = await app.inject({
      method: 'PATCH',
      url: `/api/v1/neuro-records/${draft.id}`,
      headers: authHeaders(cookie),
      payload: { reportDate: '2026-12-19' },
    })
    expect(editVoided.statusCode).toBe(409)

    // 一期评分挂载点不产生证据或融合记录
    expect(await prisma.abilityEvidence.count()).toBe(0)
    expect(await prisma.assessmentFusion.count()).toBe(0)
    expect(await prisma.abilityProfile.count()).toBe(0)
  })

  it('生效前必须有原件与可展示内容；草稿允许不完整', async () => {
    const empty = createEmptyFnirsContent()
    const created = await app.inject({
      method: 'POST',
      url: `/api/v1/learners/${learnerId}/neuro-records`,
      headers: authHeaders(cookie),
      payload: {
        modality: 'fnirs',
        reportDate: '2026-12-18',
        title: '不完整草稿',
        content: empty,
      },
    })
    expect(created.statusCode).toBe(201)
    const draft = created.json().data

    const activateNoFile = await app.inject({
      method: 'POST',
      url: `/api/v1/neuro-records/${draft.id}/activate`,
      headers: authHeaders(cookie),
    })
    expect(activateNoFile.statusCode).toBe(400)
    expect(activateNoFile.json().error.message).toContain('原件')

    const updated = await app.inject({
      method: 'PATCH',
      url: `/api/v1/neuro-records/${draft.id}`,
      headers: authHeaders(cookie),
      payload: { sourceFileId: pdfFileId },
    })
    expect(updated.statusCode).toBe(200)

    const activateEmpty = await app.inject({
      method: 'POST',
      url: `/api/v1/neuro-records/${draft.id}/activate`,
      headers: authHeaders(cookie),
    })
    expect(activateEmpty.statusCode).toBe(400)
    expect(activateEmpty.json().error.message).toContain('发布生效')
  })

  it('脑机接口通用记录支持自定义指标、文本指标与未映射键', async () => {
    const created = await app.inject({
      method: 'POST',
      url: `/api/v1/learners/${learnerId}/neuro-records`,
      headers: authHeaders(cookie),
      payload: {
        modality: 'bci',
        reportDate: '2026-12-20',
        institutionName: '星禾儿童康复中心',
        sourceFileId: pdfFileId,
        content: bciContent(),
      },
    })
    expect(created.statusCode).toBe(201)
    const draft = created.json().data
    expect(draft.modality).toBe('bci')
    expect(draft.title).toBe('脑机接口训练记录')
    expect(draft.summary).toContain('注意力神经反馈训练')
    expect(draft.findings).toHaveLength(4)
    expect(draft.findings[0].findingKey).toMatch(/^bci\.custom\./)
    expect(draft.findings[0]).toMatchObject({ numericValue: 86.5, mapped: false })
    expect(draft.findings[2]).toMatchObject({ valueType: 'text', textValue: '后半程更稳定' })
    expect(draft.findings[3].numericValue).toBeUndefined()

    const activated = await app.inject({
      method: 'POST',
      url: `/api/v1/neuro-records/${draft.id}/activate`,
      headers: authHeaders(cookie),
    })
    expect(activated.statusCode).toBe(200)
    expect(activated.json().data.status).toBe('active')
  })

  it('数值型脑机接口指标格式错误时拒绝保存', async () => {
    const content = bciContent()
    content.metrics[0].value = '不是数字'
    const response = await app.inject({
      method: 'POST',
      url: `/api/v1/learners/${learnerId}/neuro-records`,
      headers: authHeaders(cookie),
      payload: {
        modality: 'bci',
        reportDate: '2026-12-20',
        content,
      },
    })
    expect(response.statusCode).toBe(400)
    expect(response.json().error.message).toContain('数值格式不正确')
  })

  it('上传接口按用途隔离：证据入口仍不接受 PDF，报告入口要求监护人同意', async () => {
    const evidencePdf = multipartWithFields(
      { purpose: 'EVIDENCE', guardianConsent: 'true' },
      minimalPdf,
      'report.pdf',
      'application/pdf',
    )
    const rejected = await app.inject({
      method: 'POST',
      url: '/api/v1/uploads',
      headers: { ...authHeaders(cookie), 'content-type': evidencePdf.contentType },
      payload: evidencePdf.payload,
    })
    expect(rejected.statusCode).toBe(415)

    const noConsent = multipartWithFields(
      { purpose: 'NEURO_REPORT', guardianConsent: 'false' },
      minimalPdf,
      'report.pdf',
      'application/pdf',
    )
    const consentRejected = await app.inject({
      method: 'POST',
      url: '/api/v1/uploads',
      headers: { ...authHeaders(cookie), 'content-type': noConsent.contentType },
      payload: noConsent.payload,
    })
    expect(consentRejected.statusCode).toBe(403)
    expect(consentRejected.json().error.code).toBe('GUARDIAN_CONSENT_REQUIRED')
  })

  it('跨学员记录列表支持按模块筛选并排除已作废记录', async () => {
    const secondLearner = await prisma.learner.create({
      data: { code: 'XS-NEURO-002', name: '周叙', ageGroup: '9-11 岁' },
    })
    const createRecord = (targetLearnerId: string, modality: 'fnirs' | 'bci', reportDate: string) =>
      app.inject({
        method: 'POST',
        url: `/api/v1/learners/${targetLearnerId}/neuro-records`,
        headers: authHeaders(cookie),
        payload: {
          modality,
          reportDate,
          institutionName: '星禾儿童康复中心',
          sourceFileId: pdfFileId,
          content: modality === 'fnirs' ? fnirsContent() : bciContent(),
        },
      })

    const fnirsFirst = await createRecord(learnerId, 'fnirs', '2026-12-18')
    const bciRecord = await createRecord(learnerId, 'bci', '2026-12-20')
    const fnirsSecond = await createRecord(secondLearner.id, 'fnirs', '2026-12-21')
    expect(fnirsFirst.statusCode).toBe(201)
    expect(bciRecord.statusCode).toBe(201)
    expect(fnirsSecond.statusCode).toBe(201)

    const all = await app.inject({
      method: 'GET',
      url: '/api/v1/neuro-records',
      headers: authHeaders(cookie),
    })
    expect(all.statusCode).toBe(200)
    const allRecords = all.json().data as Array<{ id: string; learnerId: string; reportDate: string }>
    expect(allRecords).toHaveLength(3)
    expect(allRecords.map((record) => record.reportDate)).toEqual(['2026-12-21', '2026-12-20', '2026-12-18'])

    const fnirsOnly = await app.inject({
      method: 'GET',
      url: '/api/v1/neuro-records?modality=fnirs',
      headers: authHeaders(cookie),
    })
    expect(fnirsOnly.statusCode).toBe(200)
    const fnirsRecords = fnirsOnly.json().data as Array<{ id: string; learnerId: string; modality: string }>
    expect(fnirsRecords).toHaveLength(2)
    expect(fnirsRecords.every((record) => record.modality === 'fnirs')).toBe(true)
    expect(new Set(fnirsRecords.map((record) => record.learnerId))).toEqual(new Set([learnerId, secondLearner.id]))

    const voided = await app.inject({
      method: 'POST',
      url: `/api/v1/neuro-records/${bciRecord.json().data.id}/void`,
      headers: authHeaders(cookie),
      payload: { reason: '重复录入' },
    })
    expect(voided.statusCode).toBe(200)

    const afterVoid = await app.inject({
      method: 'GET',
      url: '/api/v1/neuro-records',
      headers: authHeaders(cookie),
    })
    expect(afterVoid.statusCode).toBe(200)
    expect(afterVoid.json().data).toHaveLength(2)

    const anonymous = await app.inject({
      method: 'GET',
      url: '/api/v1/neuro-records',
    })
    expect(anonymous.statusCode).toBe(401)
  })

  it('评分挂载点默认关闭；启用注入端口时才会收到生命周期事件', async () => {
    const events: string[] = []
    const payload = {
      learnerId,
      recordId: 'neuro-record-1',
      modality: 'fnirs' as const,
      reportDate: new Date('2026-12-18T00:00:00.000Z'),
      findings: [],
    }
    await notifyNeuroRecordChanged(prisma, { ...payload, event: 'activated' })
    await notifyNeuroRecordChanged(
      prisma,
      { ...payload, event: 'activated' },
      {
        enabled: true,
        async sync(input) {
          events.push(`${input.event}:${input.recordId}`)
        },
      },
    )
    expect(events).toEqual(['activated:neuro-record-1'])
  })
})
