import { z } from 'zod'

export const modelConnectionSchema = z.object({
  baseUrl: z.string().trim().min(1, '请填写 API 服务地址').max(2048),
  model: z.string().trim().min(1, '请填写模型名称').max(200),
  asrPath: z.string().trim().max(512).default(''),
  asrModel: z.string().trim().max(200).default(''),
})

export const modelTestSchema = modelConnectionSchema.extend({
  apiKey: z.string().trim().max(2048).regex(/^[\x21-\x7e]*$/, 'API Key 含无效字符').default(''),
}).strict()

export const modelSaveSchema = z.discriminatedUnion('enabled', [
  modelTestSchema.extend({ enabled: z.literal(true) }),
  z.object({ enabled: z.literal(false) }).strict(),
])

export type ModelTestInput = z.infer<typeof modelTestSchema>
export type ModelSaveInput = z.infer<typeof modelSaveSchema>
