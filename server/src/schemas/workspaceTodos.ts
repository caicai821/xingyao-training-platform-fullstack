import { z } from 'zod'

const todoFields = {
  id: z.string(),
  title: z.string(),
}

const workspaceTodoSchema = z.discriminatedUnion('kind', [
  z.object({ ...todoFields, kind: z.literal('profile'), status: z.literal('unconfirmed') }),
  z.object({ ...todoFields, kind: z.literal('script'), status: z.literal('generated') }),
  z.object({
    ...todoFields,
    kind: z.literal('task'),
    status: z.enum(['pending', 'queued', 'generating']),
  }),
])

export const workspaceTodosResponseSchema = z.object({ data: z.array(workspaceTodoSchema) })
export type WorkspaceTodo = z.infer<typeof workspaceTodoSchema>
