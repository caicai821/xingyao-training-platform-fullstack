import 'dotenv/config'
import { stageSceneLibraryFiles } from '../src/services/sceneLibraryFiles.js'
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Prisma, PrismaClient, type TrainingScript } from '@prisma/client'

/**
 * 把一个本地 .spz 场景接入为“生成成功”的场景任务与场景资产。
 *
 * 用法（在 server 目录执行）：
 *   npx tsx scripts/import-scene-spz.ts --file <path> --slug classroom-3dgs-01
 *
 * 可选参数：
 *   --name        资产/任务名称
 *   --scene-type  场景类型，默认取脚本的 sceneType
 *   --script      关联脚本 ID，默认取第一条已确认的小学课堂脚本
 *   --learner     学员 ID，默认取脚本关联学员
 *   --goal        训练目标 ID，默认取脚本关联目标
 *   --explore     纯观察模式：生成独立的无语音脚本，不复用对话脚本
 *   --rx/--ry/--rz 场景模型旋转修正（度），默认 90/0/0
 *
 * 文件会复制到 frontend/public/scenes/<slug>/scene.spz 与 dist/scenes/<slug>/scene.spz。
 */

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SERVER_ROOT = path.resolve(HERE, '..')
const REPO_ROOT = path.resolve(SERVER_ROOT, '..')

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`)
  if (index === -1) return undefined
  return process.argv[index + 1]
}

function hasFlag(name: string): boolean {
  return process.argv.includes(`--${name}`)
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** 与前端 compilePlan 的锚点推断保持同一套规则。 */
function anchorForStep(text: string): string {
  if (/情绪|生气|着急|难过|平静|深呼吸|休息|安抚/.test(text)) return 'quiet'
  if (/等待|轮流|轮次|坐在座位|保持/.test(text)) return 'desk'
  if (/回顾|结束|总结|做到了哪一步/.test(text)) return 'desk'
  if (/请求|帮助|举手|老师|表达|说出|问/.test(text)) return 'teacher'
  if (/门口|进入教室|离开|出去|出门/.test(text)) return 'door'
  if (/进入|安定|观察|周围|看看/.test(text)) return 'entry'
  return 'entry'
}

function interactionForStep(text: string, anchorId: string) {
  if (/等待|轮流|轮次/.test(text)) {
    return {
      kind: 'wait' as const,
      waitMs: 5000,
      successFeedback: '你在等待时保持了安静。',
      retryFeedback: '我们再来一次，先安静等一会儿。',
    }
  }
  if (anchorId === 'entry' || /进入|观察|看看/.test(text)) {
    return { kind: 'look' as const, successFeedback: '你观察了场景，很好。' }
  }
  return { kind: 'therapist_record' as const }
}

function fallbackObservationKeys(text: string): string[] {
  if (/等待|轮流|轮次/.test(text)) return ['等待时的表现', '需要的提示次数']
  if (/请求|帮助|表达|说出|举手/.test(text)) return ['主动表达次数', '需要的提示次数']
  if (/回顾|结束|总结/.test(text)) return ['参与度与停留时间', '完成步骤的顺序']
  return ['参与度与停留时间', '提示次数与回应方式']
}

/**
 * 相机锚点。这个 .spz 的模型需要用 90° X 旋转立正；
 * 下面的位置/注视点都是在“旋转后”的世界坐标里实测选出来的。
 * 换模型时按实际画面调整，或用 --rx/--ry/--rz 改朝向。
 */
const SCENE_ROTATION: [number, number, number] = [
  Number(arg('rx') ?? 90),
  Number(arg('ry') ?? 0),
  Number(arg('rz') ?? 0),
]

const ANCHORS = [
  {
    id: 'entry',
    label: '教室门口',
    yaw: 0,
    pitch: 0,
    fov: 72,
    position: [-4.5, 0.8, 1.0] as [number, number, number],
    lookAt: [2.0, 0.5, 1.0] as [number, number, number],
  },
  {
    id: 'teacher',
    label: '老师位置',
    yaw: -0.62,
    pitch: 0.02,
    fov: 72,
    position: [-2.0, 1.0, 3.0] as [number, number, number],
    lookAt: [2.0, 0.6, 0.0] as [number, number, number],
  },
  {
    id: 'desk',
    label: '自己的课桌',
    yaw: 0.18,
    pitch: -0.16,
    fov: 72,
    position: [-2.5, 0.75, 0.5] as [number, number, number],
    lookAt: [2.0, 0.45, 0.5] as [number, number, number],
  },
  {
    id: 'door',
    label: '教室门',
    yaw: Math.PI,
    pitch: 0,
    fov: 72,
    position: [0.22, 0.73, 6.72] as [number, number, number],
    lookAt: [0.22, 0.33, 0.22] as [number, number, number],
  },
  {
    id: 'board',
    label: '黑板',
    yaw: 0,
    pitch: 0.12,
    fov: 72,
    position: [-2.78, 0.63, 4.22] as [number, number, number],
    lookAt: [0.22, 0.33, 0.22] as [number, number, number],
  },
  {
    id: 'quiet',
    label: '安静角',
    yaw: 1.1,
    pitch: -0.04,
    fov: 72,
    position: [3.5, 0.9, -1.5] as [number, number, number],
    lookAt: [-2.0, 0.5, 0.5] as [number, number, number],
  },
]

const HOTSPOTS = [
  { id: 'teacher', anchorId: 'teacher', label: '老师', kind: 'person', x: 0.62, y: 0.42 },
  { id: 'help-card', anchorId: 'desk', label: '求助卡', kind: 'card', x: 0.38, y: 0.66 },
  { id: 'desk', anchorId: 'desk', label: '课桌', kind: 'object', x: 0.5, y: 0.62 },
  { id: 'door', anchorId: 'door', label: '教室门', kind: 'place', x: 0.5, y: 0.45 },
  { id: 'board', anchorId: 'board', label: '黑板', kind: 'object', x: 0.5, y: 0.35 },
  { id: 'quiet', anchorId: 'quiet', label: '安静角', kind: 'place', x: 0.55, y: 0.5 },
]

const EXPLORE_STEPS = [
  {
    id: 'observe-1',
    title: '进入场景',
    prompt: '',
    trigger: '学员进入场景后',
    expectedBehavior: '观察空间，保持停留',
    completion: '停留 5 秒',
    observationPoints: ['参与度与停留时间'],
  },
  {
    id: 'observe-2',
    title: '自由观察',
    prompt: '',
    trigger: '学员安定下来后',
    expectedBehavior: '按自己的节奏环视空间',
    completion: '完成一次环视',
    observationPoints: ['参与度与停留时间', '探索范围'],
  },
  {
    id: 'observe-3',
    title: '结束探索',
    prompt: '',
    trigger: '观察结束后',
    expectedBehavior: '在提示下回到起始位置',
    completion: '回到起始位置',
    observationPoints: ['情绪状态', '结束时的配合度'],
  },
]

interface ScriptStep {
  id?: string
  title?: string
  prompt?: string
  expectedBehavior?: string
  completion?: string
  observationPoints?: string[]
}

function compilePlan(script: TrainingScript, silent = false) {
  const steps = Array.isArray(script.steps) ? (script.steps as unknown as ScriptStep[]) : []
  const now = new Date().toISOString()
  return {
    version: 1,
    compiledFrom: silent ? 'manual' : 'script',
    anchors: ANCHORS,
    hotspots: silent ? [] : HOTSPOTS,
    steps: steps.map((step, index) => {
      const text = [step.title, step.prompt, step.expectedBehavior, step.completion]
        .filter(Boolean)
        .join(' ')
      const anchorId = anchorForStep(text)
      return {
        stepId: step.id ?? `step_${index + 1}`,
        title: step.title || `训练步骤 ${index + 1}`,
        anchorId,
        hotspotIds: silent
          ? []
          : HOTSPOTS.filter((hotspot) => hotspot.anchorId === anchorId).map((h) => h.id),
        interaction: interactionForStep(text, anchorId),
        promptText: silent ? '' : step.prompt?.trim() || `请尝试${step.expectedBehavior?.trim() || step.title || '完成当前步骤'}。`,
        observationKeys:
          Array.isArray(step.observationPoints) && step.observationPoints.length
            ? step.observationPoints
            : fallbackObservationKeys(text),
      }
    }),
    ttsDisabled: silent,
    sceneRotation: SCENE_ROTATION,
    scenePivot: [0, 0, 0],
    createdAt: now,
    updatedAt: now,
  }
}

/** 为纯观察场景创建独立脚本，避免所有 3DGS 场景复用同一套语音对话。 */
async function ensureExploreScript(
  prisma: PrismaClient,
  baseScript: TrainingScript,
  sceneType: string,
  slug: string,
  adminId: string,
): Promise<TrainingScript> {
  const code = `EXP-${slug.toUpperCase()}`
  const sceneConfig = (baseScript.sceneConfig ?? {}) as Record<string, unknown>
  const environmentElements = Array.isArray(sceneConfig.keyElements)
    ? (sceneConfig.keyElements as string[])
    : []
  const now = new Date()
  return prisma.trainingScript.upsert({
    where: { code },
    create: {
      code,
      learnerId: baseScript.learnerId,
      goalId: baseScript.goalId,
      name: `${sceneType} · 场景探索`,
      objective: '自由观察场景，熟悉空间与视角；不包含语音与对话任务。',
      scenarioSummary: '纯场景观察流程，用于 3DGS 场景演示与锚点检查。',
      status: 'CONFIRMED',
      version: 1,
      preparation: ['确认场景可正常加载', '保持环境安静，不催促'],
      environmentElements,
      steps: EXPLORE_STEPS,
      sceneAdaptation: '不启用语音提示；治疗师按画面与观察点记录。',
      cautions: ['本场景不播放语音', '不进行对话任务', '不替代临床评估'],
      sceneConfig: sceneConfig as Prisma.InputJsonValue,
      generatedBy: 'manual',
      isDemo: false,
      createdById: adminId,
      confirmedById: adminId,
      confirmedAt: now,
    },
    update: {
      name: `${sceneType} · 场景探索`,
      objective: '自由观察场景，熟悉空间与视角；不包含语音与对话任务。',
      scenarioSummary: '纯场景观察流程，用于 3DGS 场景演示与锚点检查。',
      status: 'CONFIRMED',
      preparation: ['确认场景可正常加载', '保持环境安静，不催促'],
      environmentElements,
      steps: EXPLORE_STEPS,
      sceneAdaptation: '不启用语音提示；治疗师按画面与观察点记录。',
      cautions: ['本场景不播放语音', '不进行对话任务', '不替代临床评估'],
      sceneConfig: sceneConfig as Prisma.InputJsonValue,
      isDemo: false,
      confirmedById: adminId,
      confirmedAt: now,
    },
  })
}

async function resolveScript(prisma: PrismaClient): Promise<TrainingScript> {
  const scriptId = arg('script')
  if (scriptId) {
    const found = await prisma.trainingScript.findUnique({ where: { id: scriptId } })
    if (!found) throw new Error(`未找到脚本：${scriptId}`)
    return found
  }

  const classroom = await prisma.trainingScript.findFirst({
    where: {
      status: 'CONFIRMED',
      name: { contains: '在课堂中主动请求帮助' },
      sceneConfig: { path: ['sceneType'], string_contains: '课堂' },
    },
    orderBy: { createdAt: 'asc' },
  })
  if (classroom) return classroom

  const fallback = await prisma.trainingScript.findFirst({
    where: { status: 'CONFIRMED' },
    orderBy: { createdAt: 'asc' },
  })
  if (!fallback) throw new Error('数据库里没有已确认脚本，无法关联场景')
  return fallback
}

async function main() {
  const file = arg('file')
  if (!file) throw new Error('缺少 --file <spz 路径>')
  if (!existsSync(file)) throw new Error(`文件不存在：${file}`)

  const ext = path.extname(file).toLowerCase()
  if (ext !== '.spz' && ext !== '.ply' && ext !== '.sog' && ext !== '.splat') {
    throw new Error(`只支持 splat 文件（.spz/.ply/.sog/.splat），收到：${ext}`)
  }

  const prisma = new PrismaClient()
  try {
    const libraryAssetId = arg('library-asset')
    if (libraryAssetId) {
      const asset = await prisma.sceneAsset.findUnique({ where: { id: libraryAssetId } })
      if (!asset || asset.archivedAt || asset.isDemo || asset.representation !== '3dgs') {
        throw new Error('请指定已登记、未归档的真实 3DGS 场景资产')
      }
      const uploadDir = path.resolve(process.cwd(), process.env.UPLOAD_DIR ?? './uploads')
      await stageSceneLibraryFiles(uploadDir, asset.id, file, arg('thumbnail') || undefined)
      console.log(`已准备上架文件，请在 /assets/${asset.id} 核验并发布`)
      return
    }
    const baseScript = await resolveScript(prisma)
    const sceneConfig = (baseScript.sceneConfig ?? {}) as Record<string, unknown>
    const sceneType =
      arg('scene-type') || String(sceneConfig.sceneType ?? '小学课堂')
    const slug = slugify(arg('slug') || `scene-${Date.now()}`)
    if (!slug) throw new Error('--slug 不能为空')

    const name =
      arg('name') ||
      `${sceneType} · 3DGS 场景`
    const learnerId = arg('learner') || baseScript.learnerId
    const goalId = arg('goal') || baseScript.goalId

    const publicDir = path.join(REPO_ROOT, 'public', 'scenes', slug)
    const distDir = path.join(REPO_ROOT, 'dist', 'scenes', slug)
    const fileName = `scene${ext}`
    const sceneFileUrl = `/scenes/${slug}/${fileName}`

    mkdirSync(publicDir, { recursive: true })
    copyFileSync(file, path.join(publicDir, fileName))
    let distCopied = false
    if (existsSync(path.join(REPO_ROOT, 'dist'))) {
      mkdirSync(distDir, { recursive: true })
      copyFileSync(file, path.join(distDir, fileName))
      distCopied = true
    }

    const admin = await prisma.user.findFirst({
      where: { role: 'ADMIN', status: 'ACTIVE' },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    })
    if (!admin) throw new Error('缺少管理员账号，无法写入创建人')

    const silent = hasFlag('explore')
    const script = silent
      ? await ensureExploreScript(prisma, baseScript, sceneType, slug, admin.id)
      : baseScript

    const code = `RW-3DGS-${slug.toUpperCase()}`
    const previewSeed = `3dgs:${slug}`
    const now = new Date()
    const result = {
      previewSeed,
      resolution: '3DGS',
      sceneFileUrl,
      notes: '由 3D 场景生成服务返回的 3DGS 结果，已归档。',
      isDemo: false,
      format: ext.replace('.', ''),
      fileSize: statSync(file).size,
    }
    const plan = compilePlan(script, silent)
    const tags = silent
      ? [sceneType, '场景探索', '3DGS', '无语音']
      : [sceneType, '训练脚本', '3DGS']

    const task = await prisma.sceneTask.upsert({
      where: { code },
      create: {
        code,
        sourceType: 'SCRIPT',
        sceneName: name,
        scenePurpose: script.objective,
        prompt: script.scenarioSummary,
        learnerId,
        trainingGoalId: goalId,
        scriptId: script.id,
        sceneConfig: sceneConfig as Prisma.InputJsonValue,
        status: 'SUCCEEDED',
        progress: 100,
        providerMode: '3dgs-import',
        isDemo: false,
        createdById: admin.id,
        submittedAt: now,
        completedAt: now,
        result: result as Prisma.InputJsonValue,
      },
      update: {
        sceneName: name,
        learnerId,
        trainingGoalId: goalId,
        scriptId: script.id,
        sceneConfig: sceneConfig as Prisma.InputJsonValue,
        status: 'SUCCEEDED',
        progress: 100,
        errorCode: null,
        errorMessage: null,
        completedAt: now,
        result: result as Prisma.InputJsonValue,
      },
    })

    const asset = await prisma.sceneAsset.upsert({
      where: { taskId: task.id },
      create: {
        taskId: task.id,
        name,
        sceneType,
        description: `基于训练脚本《${script.name}》生成的 3DGS 场景结果，包含课堂锚点、热区与步骤映射。`,
        learnerId,
        trainingGoalId: goalId,
        scriptId: script.id,
        sourceType: 'SCRIPT',
        tags,
        previewSeed,
        representation: '3dgs',
        sceneFileUrl,
        planJson: plan as Prisma.InputJsonValue,
        isDemo: false,
        note: '3DGS 场景结果已归档，可直接开始训练。',
        createdById: admin.id,
      },
      update: {
        name,
        sceneType,
        description: `基于训练脚本《${script.name}》生成的 3DGS 场景结果，包含课堂锚点、热区与步骤映射。`,
        learnerId,
        trainingGoalId: goalId,
        scriptId: script.id,
        tags,
        previewSeed,
        representation: '3dgs',
        sceneFileUrl,
        planJson: plan as Prisma.InputJsonValue,
        isDemo: false,
        note: '3DGS 场景结果已归档，可直接开始训练。',
        archivedAt: null,
      },
    })

    // 写入一条工作区动态，让工作台能看到这次生成。
    const existingActivity = await prisma.activity.findFirst({
      where: { type: 'TASK', link: `/scenes/tasks/${task.id}` },
      select: { id: true },
    })
    if (!existingActivity) {
      await prisma.activity.create({
        data: {
          type: 'TASK',
          title: '场景任务生成成功',
          detail: name,
          link: `/scenes/tasks/${task.id}`,
          actorId: admin.id,
        },
      })
    }

    console.log('已接入生成结果')
    console.log(`  任务：${task.code} (${task.id})`)
    console.log(`  资产：${asset.id}`)
    console.log(`  名称：${asset.name}`)
    console.log(`  学员：${learnerId}`)
    console.log(`  脚本：${script.name} (${script.id})`)
    console.log(`  文件：${sceneFileUrl}`)
    console.log(`  前端：public/scenes/${slug}/${fileName}`)
    console.log(`  构建：${distCopied ? `dist/scenes/${slug}/${fileName}` : '未发现 dist，跳过'}`)
    console.log(`  步骤：${plan.steps.length} 个，锚点：${plan.anchors.length} 个`)
    console.log(`  打开：/assets/${asset.id}`)
    console.log(`  训练：/training/asset/${asset.id}`)
  } finally {
    await prisma.$disconnect()
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
