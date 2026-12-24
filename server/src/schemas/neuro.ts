import { z } from 'zod'
import {
  NEURO_GRADES,
  NEURO_MODALITIES,
  NEURO_PRIORITIES,
  NEURO_SCHEDULE_DAYS,
} from '../config/neuro.js'

const shortText = (max = 200) => z.string().trim().max(max)
const longText = (max = 6000) => z.string().trim().max(max)
const lineList = z.array(z.string().trim().min(1, '内容不能为空行').max(500)).max(80)

export const neuroModalitySchema = z.enum(NEURO_MODALITIES)
export const neuroGradeSchema = z.enum(NEURO_GRADES)
export const neuroPrioritySchema = z.enum(NEURO_PRIORITIES)
export const neuroRecordStatusSchema = z.enum(['draft', 'active', 'void'])

/** 报告日期使用 YYYY-MM-DD，按 UTC 零点落库，避免跨时区偏移。 */
export const neuroReportDateSchema = z
  .string()
  .trim()
  .refine((value) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
    const time = Date.parse(`${value}T00:00:00.000Z`)
    return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value
  }, '请填写有效的报告日期（YYYY-MM-DD）')

const neuroNotesSchema = z
  .object({
    disclaimer: longText(6000).default(''),
    remark: longText(4000).default(''),
    signerName: shortText(80).default(''),
    signedDate: shortText(40).default(''),
  })
  .default({ disclaimer: '', remark: '', signerName: '', signedDate: '' })

/* ----------------------------- 近红外模板 ----------------------------- */

const scaleSchema = z.object({
  name: shortText(120).min(1, '请填写量表名称'),
  value: shortText(80).default(''),
  unit: shortText(40).default(''),
  note: shortText(300).default(''),
})

const evaluationItemSchema = z.object({
  findingKey: shortText(120).default(''),
  label: shortText(120).min(1, '请填写评估项名称'),
  grade: neuroGradeSchema.default('unknown'),
  group: shortText(80).default(''),
  note: shortText(500).default(''),
})

const moduleSchema = z.object({
  name: shortText(160).min(1, '请填写训练模块名称'),
  paradigm: shortText(120).default(''),
  grade: neuroGradeSchema.default('unknown'),
  priority: neuroPrioritySchema.default('P3'),
  included: z.boolean().default(true),
  frequency: shortText(80).default(''),
  startLevel: shortText(80).default(''),
  targets: lineList.default([]),
  abnormalities: lineList.default([]),
  goals: z
    .object({
      short: longText(2000).default(''),
      mid: longText(2000).default(''),
      long: longText(2000).default(''),
    })
    .default({ short: '', mid: '', long: '' }),
  startTask: longText(2000).default(''),
  progression: lineList.default([]),
  supportLevel: shortText(200).default(''),
  peerStrategy: shortText(500).default(''),
  durationNote: shortText(200).default(''),
  note: longText(2000).default(''),
})

const nftPlanSchema = z
  .object({
    included: z.boolean().default(false),
    note: longText(2000).default(''),
    targets: z
      .array(
        z.object({
          target: shortText(80).min(1, '请填写靶点名称'),
          brainRegion: shortText(120).min(1, '请填写靶点脑区'),
          rationale: longText(1000).default(''),
        }),
      )
      .max(12)
      .default([]),
    sessionDuration: shortText(80).default(''),
    frequency: shortText(80).default(''),
    cycle: shortText(80).default(''),
    feedbackForm: longText(1000).default(''),
    monitoringIndicators: lineList.default([]),
    reassessmentNote: longText(2000).default(''),
  })
  .default({
    included: false,
    note: '',
    targets: [],
    sessionDuration: '',
    frequency: '',
    cycle: '',
    feedbackForm: '',
    monitoringIndicators: [],
    reassessmentNote: '',
  })

const scheduleSchema = z
  .object({
    rows: z
      .array(
        z.object({
          timeSlot: shortText(80).min(1, '请填写时段'),
          days: z
            .array(shortText(300))
            .length(NEURO_SCHEDULE_DAYS.length, '课表需填写周一至周五 5 列')
            .default(['', '', '', '', '']),
        }),
      )
      .max(12)
      .default([]),
    note: longText(1000).default(''),
  })
  .default({ rows: [], note: '' })

const familyGuidanceSchema = z
  .object({
    suggestions: lineList.default([]),
    frequencyNote: shortText(300).default(''),
  })
  .default({ suggestions: [], frequencyNote: '' })

const followUpSchema = z.object({
  timepoint: shortText(120).min(1, '请填写复评时间点'),
  items: lineList.default([]),
  note: shortText(500).default(''),
})

const efficacySchema = z
  .object({
    indicators: lineList.default([]),
    criteria: z
      .array(
        z.object({
          level: shortText(80).min(1, '请填写判定等级'),
          criteria: longText(1000).min(1, '请填写判定标准'),
        }),
      )
      .max(20)
      .default([]),
  })
  .default({ indicators: [], criteria: [] })

export const fnirsReportContentSchema = z.object({
  kind: z.literal('fnirs'),
  schemaVersion: z.literal(1).default(1),
  snapshot: z
    .object({
      childName: shortText(80).default(''),
      age: shortText(40).default(''),
      sex: shortText(20).default(''),
      diagnosis: shortText(120).default(''),
      severity: shortText(80).default(''),
      subtype: shortText(80).default(''),
      handedness: shortText(40).default(''),
      medication: shortText(80).default(''),
      comorbidityCount: shortText(40).default(''),
      cooperation: shortText(80).default(''),
      dataQuality: shortText(80).default(''),
      scales: z.array(scaleSchema).max(30).default([]),
      symptoms: lineList.default([]),
    })
    .default({
      childName: '',
      age: '',
      sex: '',
      diagnosis: '',
      severity: '',
      subtype: '',
      handedness: '',
      medication: '',
      comorbidityCount: '',
      cooperation: '',
      dataQuality: '',
      scales: [],
      symptoms: [],
    }),
  evaluation: z
    .object({
      items: z.array(evaluationItemSchema).max(40).default([]),
      summary: longText(4000).default(''),
    })
    .default({ items: [], summary: '' }),
  modules: z.array(moduleSchema).max(30).default([]),
  nftPlan: nftPlanSchema,
  schedule: scheduleSchema,
  family: familyGuidanceSchema,
  followUps: z.array(followUpSchema).max(12).default([]),
  efficacy: efficacySchema,
  notes: neuroNotesSchema,
})

/* --------------------------- 脑机接口通用模板 -------------------------- */

const bciMetricSchema = z.object({
  findingKey: shortText(120).default(''),
  name: shortText(120).min(1, '请填写指标名称'),
  valueType: z.enum(['number', 'text']).default('number'),
  value: shortText(200).default(''),
  unit: shortText(40).default(''),
  note: shortText(300).default(''),
})

export const bciRecordContentSchema = z.object({
  kind: z.literal('bci'),
  schemaVersion: z.literal(1).default(1),
  snapshot: z
    .object({
      childName: shortText(80).default(''),
      cooperation: shortText(80).default(''),
      dataQuality: shortText(80).default(''),
    })
    .default({ childName: '', cooperation: '', dataQuality: '' }),
  training: z
    .object({
      paradigm: shortText(120).default(''),
      target: longText(1000).default(''),
      duration: shortText(80).default(''),
      frequency: shortText(80).default(''),
      completion: shortText(200).default(''),
      conclusion: longText(4000).default(''),
    })
    .default({ paradigm: '', target: '', duration: '', frequency: '', completion: '', conclusion: '' }),
  metrics: z.array(bciMetricSchema).max(60).default([]),
  notes: z
    .object({
      disclaimer: longText(6000).default(''),
      remark: longText(4000).default(''),
      signerName: shortText(80).default(''),
      signedDate: shortText(40).default(''),
      adverseEvents: longText(2000).default(''),
    })
    .default({
      disclaimer: '',
      remark: '',
      signerName: '',
      signedDate: '',
      adverseEvents: '',
    }),
})

export const neuroContentSchema = z.discriminatedUnion('kind', [
  fnirsReportContentSchema,
  bciRecordContentSchema,
])

/* ------------------------------- 请求体 ------------------------------- */

export const neuroRecordCreateSchema = z
  .object({
    modality: neuroModalitySchema,
    reportDate: neuroReportDateSchema,
    title: shortText(160).default(''),
    institutionName: shortText(160).default(''),
    sourceFileId: z.string().trim().min(1).max(64).nullable().optional(),
    content: neuroContentSchema,
  })
  .superRefine((value, ctx) => {
    if (value.content.kind !== value.modality) {
      ctx.addIssue({
        code: 'custom',
        path: ['content', 'kind'],
        message: '报告内容模板与所选模块不一致',
      })
    }
  })

export type NeuroRecordCreateInput = z.infer<typeof neuroRecordCreateSchema>

export const neuroRecordUpdateSchema = z.object({
  reportDate: neuroReportDateSchema.optional(),
  title: shortText(160).optional(),
  institutionName: shortText(160).optional(),
  sourceFileId: z.string().trim().min(1).max(64).nullable().optional(),
  content: neuroContentSchema.optional(),
})

export type NeuroRecordUpdateInput = z.infer<typeof neuroRecordUpdateSchema>

export const neuroRecordListQuery = z.object({
  modality: neuroModalitySchema.optional(),
})

export const neuroRecordVoidSchema = z.object({
  reason: shortText(500).default(''),
})

export const neuroFindingDefinitionListQuery = z.object({
  modality: neuroModalitySchema.optional(),
})
