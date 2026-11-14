import 'dotenv/config'
import { PrismaClient } from '@prisma/client'
import type { Prisma } from '@prisma/client'
import {
  DIMENSION_SOURCE_WEIGHTS,
  FUSION_ALGORITHM_VERSION,
  FUSION_DECAY_TAU_DAYS,
  FUSION_DIMENSION_KEYS,
  FUSION_DIMENSION_LABELS,
  LEGACY_DIMENSION_KEYS,
} from '../src/config/fusionConfig.js'
import { fusionConfigHash, round1 } from '../src/services/fusion.js'

const prisma = new PrismaClient()

/* ----------------------------- 可复现随机 ----------------------------- */
function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const rand = mulberry32(20261110)
const pick = <T,>(list: T[]): T => list[Math.floor(rand() * list.length)]
const randInt = (min: number, max: number) => Math.floor(rand() * (max - min + 1)) + min
const randScore = (min = 2.0, max = 4.6) => round1(min + rand() * (max - min))
const chance = (p: number) => rand() < p
const daysAgo = (days: number, hour = 10) => {
  const d = new Date()
  d.setDate(d.getDate() - days)
  d.setHours(hour, randInt(0, 59), 0, 0)
  return d
}
const daysLater = (days: number) => {
  const d = new Date()
  d.setDate(d.getDate() + days)
  return d
}

const NAMES = [
  '林小满', '周子墨', '陈思远', '许一诺', '赵安然',
  '孙嘉禾', '李沐晴', '吴承泽', '郑语桐', '王梓萱',
  '徐若谷', '何清越', '高星野', '罗知夏', '谢云舒',
  '唐一凡', '苏念安', '沈亦舟', '韩书宁', '程砚秋',
  '顾南星', '叶芷晴', '蒋牧阳', '杜雨桐', '姚景行',
  '方以宁', '白亦辰', '秦望舒', '孟可心', '邵思齐',
  '贺知遥', '龚小川', '潘若曦', '范嘉树', '任楚楚',
  '尹一鸣', '石清和', '廖云帆', '谭予安', '崔明泽',
  '程一诺', '江语晨', '梁思远',
]

const AGE_GROUPS = ['3-6 岁', '6-8 岁', '9-12 岁']
const TRAITS = [
  '喜欢结构化任务', '对声音敏感', '需要过渡提示', '注意力持续时间较短',
  '喜欢动手操作', '喜欢绘本', '对环境变化敏感', '喜欢模仿同伴',
  '表达意愿较强', '容易分心', '完成任务后需要即时反馈',
]
const INTERESTS = ['积木', '绘本', '拼图', '绘画', '音乐', '角色扮演', '拼装模型', '户外活动', '手工', '数字游戏']
const COMMUNICATION = ['短句表达', '图文结合', '手势辅助', '口语为主', '需要重复提示']
const PROMPT_PREF = ['视觉提示卡', '口头提示', '示范引导', '流程卡']
const ENV_NOTES = ['安静环境', '减少视觉干扰', '熟悉环境', '小空间', '自然光充足']
const NOTES_POOL = [
  '由带教老师持续观察记录，建议每周复盘一次。',
  '近期状态平稳，可按既定节奏推进训练。',
  '对熟悉流程接受度高，新任务需要提前预告。',
  '建议家长与教师使用一致的提示方式。',
  '训练后容易疲劳，单次时长控制在 20 分钟内。',
]

const DIM_TEXT: Record<string, { s: string; c: string }> = {
  communication: { s: '能用短句表达基本需求', c: '复杂句表达需要提示' },
  social: { s: '愿意在熟悉同伴旁参与活动', c: '主动发起互动仍较少' },
  attention: { s: '在结构化任务中可保持注意', c: '任务切换时需要提醒' },
  emotion: { s: '能识别常见情绪表情', c: '情绪激动时表达方式有限' },
  adaptation: { s: '在预告后可接受环境变化', c: '陌生环境适应需要缓冲' },
  dailyLiving: { s: '能按流程完成自理步骤', c: '步骤较多时需要流程卡' },
  cognition: { s: '能理解并执行两步指令', c: '多步指令需要拆分' },
  learning: { s: '对兴趣材料参与度高', c: '兴趣迁移需要引导' },
  motorCoordination: { s: '握笔姿势基本稳定', c: '精细动作速度偏慢' },
  sensoryPerception: { s: '对常规声光刺激可适应', c: '嘈杂环境容易分心' },
  executiveFunction: { s: '能在提示下按计划完成任务', c: '计划与检查环节需要支持' },
  peerPlay: { s: '能参与简单的同伴游戏', c: '轮流与协商需要示范' },
}

const GOAL_LIBRARY: Record<string, { title: string; category: string; criteria: string }> = {
  communication: {
    title: '在课堂中主动请求帮助',
    category: '沟通表达',
    criteria: '遇到困难时能在 10 秒内用短句向教师请求帮助，连续 3 次达成。',
  },
  social: {
    title: '与同伴轮流完成合作游戏',
    category: '社交互动',
    criteria: '在教师提示下完成 3 轮轮流，过程中无抢夺行为。',
  },
  attention: {
    title: '在提示下完成连续三步任务',
    category: '注意力',
    criteria: '独立完成三步流程卡任务，中途离座不超过 1 次。',
  },
  emotion: {
    title: '识别并表达基本情绪',
    category: '情绪调节',
    criteria: '能正确指认 4 种基本情绪，并用短句表达自己的感受。',
  },
  adaptation: {
    title: '在环境变化时使用过渡提示',
    category: '环境适应',
    criteria: '活动切换前接受预告，并在 1 分钟内进入新活动。',
  },
  dailyLiving: {
    title: '独立完成餐前准备流程',
    category: '生活自理',
    criteria: '按流程卡完成洗手、取餐具、就座三个步骤。',
  },
  cognition: {
    title: '理解并执行多步指令',
    category: '认知理解',
    criteria: '连续完成包含 3 个动作的指令，正确率不低于 80%。',
  },
  learning: {
    title: '用兴趣材料保持学习参与',
    category: '学习参与',
    criteria: '在兴趣材料任务中保持参与 15 分钟，完成既定目标。',
  },
}

const SCENES = [
  {
    type: '小学课堂',
    theme: '课堂请求帮助',
    elements: ['独立课桌', '黑板', '流程卡', '材料托盘'],
    visual: ['自然柔和', '写实风格'],
    sensory: ['减少视觉干扰'],
  },
  {
    type: '幼儿园教室',
    theme: '集体活动参与',
    elements: ['圆形地毯', '玩具收纳柜', '绘本书架', '矮桌'],
    visual: ['明亮', '自然柔和'],
    sensory: ['降低背景噪音'],
  },
  {
    type: '家庭客厅',
    theme: '家庭任务练习',
    elements: ['沙发', '茶几', '收纳篮', '任务卡'],
    visual: ['温馨', '写实风格'],
    sensory: ['自然光充足'],
  },
  {
    type: '安静休息区',
    theme: '情绪调节',
    elements: ['软垫', '感官玩具', '情绪卡', '隔音屏风'],
    visual: ['低饱和', '柔和光线'],
    sensory: ['安静', '减少视觉干扰'],
  },
  {
    type: '感统训练室',
    theme: '动作协调练习',
    elements: ['平衡木', '软体障碍', '触觉垫', '任务指示牌'],
    visual: ['明亮', '安全防护'],
    sensory: ['防滑地面'],
  },
]

const STEP_TEMPLATES = [
  { title: '进入情境', trigger: '学员进入场景并安定下来后', prompt: '“我们在这个场景里练习今天的任务。”', expected: '学员观察场景并保持停留', completion: '完成当前步骤，并在 5 秒内回应提示' },
  { title: '理解任务', trigger: '学员注意力转向任务卡后', prompt: '“先看看卡片，告诉我第一步做什么。”', expected: '学员指出或说出第一步', completion: '正确指出任务步骤' },
  { title: '执行练习', trigger: '学员开始执行任务后', prompt: '“需要帮忙的时候可以告诉我。”', expected: '学员按步骤完成任务，必要时请求帮助', completion: '完成核心动作并得到确认' },
  { title: '复盘回顾', trigger: '任务完成后', prompt: '“刚才哪一步最顺利？下次想先做哪一步？”', expected: '学员用短句回顾任务', completion: '完成一次简短回顾' },
]

function assessmentScores() {
  const scores: Record<string, unknown> = {}
  for (const key of LEGACY_DIMENSION_KEYS) {
    const score = randScore(2.0, 4.6)
    const text = DIM_TEXT[key]
    scores[key] = {
      score,
      description: score >= 3.6 ? text.s : text.c,
      strengths: score >= 3.4 ? text.s : '在熟悉情境中可以完成基本步骤',
      concerns: score < 3.4 ? text.c : '在复杂情境中仍需要适度提示',
      observation: `${pick(['课堂观察', '家庭反馈', '个训记录', '场景任务观察'])}：${score >= 3.4 ? '表现稳定' : '需要更多提示与练习'}，建议继续记录提示次数变化。`,
    }
  }
  return scores
}

async function main() {
  const admin = await prisma.user.findFirst({ where: { role: 'ADMIN' }, select: { id: true } })
  const adminId = admin?.id ?? null
  const existing = new Set(
    (await prisma.learner.findMany({ select: { code: true } })).map((item) => item.code),
  )

  let createdLearners = 0
  let createdProfiles = 0
  let createdTasks = 0
  let createdAssets = 0
  let createdEvidences = 0

  for (let index = 0; index < NAMES.length; index += 1) {
    const code = `XS-2026-${String(41 + index).padStart(3, '0')}`
    if (existing.has(code)) continue
    const name = NAMES[index]
    const ageGroup = pick(AGE_GROUPS)
    const status = chance(0.86) ? 'ACTIVE' : chance(0.6) ? 'PAUSED' : 'ARCHIVED'
    const createdAt = daysAgo(randInt(6, 120), randInt(8, 17))
    const assessmentAt = new Date(createdAt.getTime() + 24 * 3600 * 1000)
    const profileAt = new Date(assessmentAt.getTime() + 2 * 3600 * 1000)
    const goalAt = new Date(profileAt.getTime() + 24 * 3600 * 1000)
    const scriptAt = new Date(goalAt.getTime() + 24 * 3600 * 1000)
    const scores = assessmentScores()
    const weakKey = Object.entries(scores)
      .map(([key, value]) => ({ key, score: (value as { score: number }).score }))
      .sort((a, b) => a.score - b.score)[0].key
    const strongKeys = LEGACY_DIMENSION_KEYS.filter((key) => {
      const entry = scores[key] as { score: number }
      return entry.score >= 3.4
    }).slice(0, 2)
    const goalDef = GOAL_LIBRARY[weakKey]

    const result = await prisma.$transaction(async (tx) => {
      const learner = await tx.learner.create({
        data: {
          code,
          name,
          nickname: pick(['乐乐', '安安', '小宇', '朵朵', '年年', '禾禾', '满满', '星星']),
          ageGroup,
          status,
          traits: [pick(TRAITS), pick(TRAITS)].filter((v, i, arr) => arr.indexOf(v) === i),
          interests: [pick(INTERESTS), pick(INTERESTS)].filter((v, i, arr) => arr.indexOf(v) === i),
          communicationStyle: pick(COMMUNICATION),
          promptPreference: pick(PROMPT_PREF),
          environmentNotes: pick(ENV_NOTES),
          currentGoalText: goalDef.title,
          notes: pick(NOTES_POOL),
          lastAssessmentAt: assessmentAt,
          archivedAt: status === 'ARCHIVED' ? daysAgo(randInt(1, 5)) : null,
          createdById: adminId,
          createdAt,
          updatedAt: goalAt,
        },
      })

      const assessment = await tx.abilityAssessment.create({
        data: {
          learnerId: learner.id,
          author: pick(['班主任', '个训教师', '资源教师', '家长+教师联合']),
          scores: scores as Prisma.InputJsonValue,
          generalNotes: '结合近两周课堂、家庭与个训观察汇总，建议按月更新。',
          createdById: adminId,
          createdAt: assessmentAt,
        },
      })

      const fusionDimensions = FUSION_DIMENSION_KEYS.map((key) => {
        const manual = (scores as Record<string, { score?: number }>)[key]?.score
        const score = manual ?? randScore(2.2, 4.2)
        return {
          key,
          score,
          baseScore: score,
          confidence: round1(0.55 + rand() * 0.35),
          coverage: round1(0.5 + rand() * 0.5),
          insufficient: false,
          conflict: false,
          evidenceRefs: [] as string[],
        }
      })
      const overallScore = round1(
        fusionDimensions.reduce((sum, item) => sum + item.score, 0) / fusionDimensions.length,
      )
      const legacyDimensions = fusionDimensions.filter((item) =>
        (LEGACY_DIMENSION_KEYS as string[]).includes(item.key),
      )
      const legacyOverallScore = round1(
        legacyDimensions.reduce((sum, item) => sum + item.score, 0) / legacyDimensions.length,
      )
      const fusionSnapshot = {
        id: `preview-${learner.id}`,
        learnerId: learner.id,
        assessmentId: assessment.id,
        dimensions: fusionDimensions,
        overallScore,
        legacyOverallScore,
        algorithmVersion: FUSION_ALGORITHM_VERSION,
        configHash: fusionConfigHash(FUSION_DECAY_TAU_DAYS),
        trigger: 'INITIAL',
        sourceEvidenceIds: [] as string[],
        evidenceCount: 0,
        insufficientCount: 0,
        conflictCount: 0,
        createdAt: profileAt.toISOString(),
      }

      const fusion = await tx.assessmentFusion.create({
        data: {
          learnerId: learner.id,
          assessmentId: assessment.id,
          dimensionScores: fusionDimensions as unknown as Prisma.InputJsonValue,
          overallScore,
          legacyOverallScore,
          algorithmVersion: FUSION_ALGORITHM_VERSION,
          configHash: fusionConfigHash(FUSION_DECAY_TAU_DAYS),
          trigger: 'INITIAL',
          sourceEvidenceIds: [],
          evidenceCount: 0,
          insufficientCount: 0,
          conflictCount: 0,
          createdAt: profileAt,
        },
      })

      const strongLabels = (strongKeys.length ? strongKeys : LEGACY_DIMENSION_KEYS.slice(0, 2)).map(
        (key) => FUSION_DIMENSION_LABELS[key as keyof typeof FUSION_DIMENSION_LABELS],
      )
      const weakLabel = FUSION_DIMENSION_LABELS[weakKey as keyof typeof FUSION_DIMENSION_LABELS]
      const summary = `在${strongLabels[0]}、${strongLabels[1]}方面表现相对稳定，${weakLabel}仍有进一步提升空间。结合日常观察，建议从结构清晰、提示明确的情境开始练习，并逐步减少辅助。`
      const profile = await tx.abilityProfile.create({
        data: {
          learnerId: learner.id,
          assessmentId: assessment.id,
          status: 'CONFIRMED',
          summary,
          strengths: strongLabels.map((label) => `${label}可作为练习切入点`),
          developmentAreas: [`${weakLabel}建议增加示范与分步练习`],
          recommendations: [
            '活动切换前提前预告，并保留固定的过渡信号。',
            '将多步指令拆分为单步或两步，并配合图示。',
            '记录每次练习中的提示次数与回应方式，按周复盘。',
          ],
          dimensionInsights: Object.fromEntries(
            LEGACY_DIMENSION_KEYS.map((key) => {
              const entry = scores[key] as { score: number }
              const label = FUSION_DIMENSION_LABELS[key as keyof typeof FUSION_DIMENSION_LABELS]
              return [key, `${label}维度当前 ${entry.score} 分，${entry.score >= 3.4 ? '表现稳定，可逐步减少提示' : '建议增加提示与分步练习'}。`]
            }),
          ) as Prisma.InputJsonValue,
          observationSnapshot: `${pick(['近两周', '近一个月', '本阶段'])}共记录 ${randInt(4, 12)} 次观察，整体状态平稳，提示后任务完成度较好。`,
          generatedBy: 'fusion',
          isDemo: false,
          createdById: adminId,
          confirmedById: adminId,
          confirmedAt: profileAt,
          createdAt: profileAt,
          updatedAt: goalAt,
          fusionId: fusion.id,
          fusionSnapshot: fusionSnapshot as unknown as Prisma.InputJsonValue,
          feedbackCount: randInt(0, 2),
        },
      })

      await tx.abilityProfileRevision.create({
        data: {
          profileId: profile.id,
          revision: 1,
          action: 'created',
          snapshot: {
            summary,
            strengths: profile.strengths,
            developmentAreas: profile.developmentAreas,
            recommendations: profile.recommendations,
            status: 'CONFIRMED',
          } as Prisma.InputJsonValue,
          note: '画像生成并确认',
          createdById: adminId,
          createdAt: profileAt,
        },
      })

      const goal = await tx.trainingGoal.create({
        data: {
          learnerId: learner.id,
          profileId: profile.id,
          title: goalDef.title,
          category: goalDef.category,
          description: `围绕${weakLabel}设计可观察、可重复的练习任务，场景与提示方式保持一致。`,
          successCriteria: goalDef.criteria,
          relatedDimensions: [weakKey],
          priority: chance(0.55) ? 'HIGH' : 'MEDIUM',
          status: chance(0.7) ? 'PLANNING' : 'IN_PROGRESS',
          targetDate: daysLater(randInt(30, 90)),
          createdById: adminId,
          createdAt: goalAt,
          updatedAt: goalAt,
        },
      })

      const scene = pick(SCENES)
      const steps = STEP_TEMPLATES.map((step, stepIndex) => ({
        id: `step_${stepIndex + 1}`,
        title: step.title,
        trigger: step.trigger,
        prompt: step.prompt,
        expectedBehavior: step.expected,
        completion: step.completion,
        observationPoints: ['参与度与停留时间', '提示次数与回应方式'],
      }))
      const sceneConfig = {
        theme: scene.theme,
        sceneType: scene.type,
        complexity: pick(['简洁', '适中', '丰富']),
        visualStyle: scene.visual,
        sensoryPrefs: scene.sensory,
        keyElements: scene.elements,
        avoidElements: ['突发噪音', '拥挤的人群'],
        characters: '保留教师与学员角色，位置与环境保持自然、简洁。',
      }
      const scriptName = `${goalDef.title} · ${scene.type}情境`
      const script = await tx.trainingScript.create({
        data: {
          code: `JB-2026-${String(101 + index)}`,
          learnerId: learner.id,
          goalId: goal.id,
          name: scriptName,
          objective: `在${scene.type}情境中完成 4 个连续步骤的练习。`,
          scenarioSummary: `以${goalDef.title}为主题布置${scene.type}，通过流程卡与环境提示支持学员完成练习。`,
          status: 'CONFIRMED',
          version: 1,
          preparation: ['准备流程卡与任务材料', '提前说明活动顺序', '设置安静的过渡角'],
          environmentElements: scene.elements,
          steps: steps as unknown as Prisma.InputJsonValue,
          sceneAdaptation: '场景元素保持固定布局，提示卡置于学员视线范围内。',
          cautions: ['避免突然提高音量', '任务失败时先安抚再重试'],
          sceneConfig: sceneConfig as Prisma.InputJsonValue,
          generatedBy: 'pipeline',
          isDemo: false,
          createdById: adminId,
          confirmedById: adminId,
          confirmedAt: scriptAt,
          createdAt: scriptAt,
          updatedAt: scriptAt,
          profileFusionId: fusion.id,
        },
      })

      await tx.scriptVersion.create({
        data: {
          scriptId: script.id,
          version: 1,
          savedAt: scriptAt,
          name: scriptName,
          objective: script.objective,
          scenarioSummary: script.scenarioSummary,
          steps: steps as unknown as Prisma.InputJsonValue,
          note: '初始版本',
          createdById: adminId,
        },
      })

      const taskAt = new Date(scriptAt.getTime() + 24 * 3600 * 1000)
      const succeededTask = await tx.sceneTask.create({
        data: {
          code: `RW-2026-${String(201 + index * 2)}`,
          sourceType: 'SCRIPT',
          sceneName: `${scene.type} · ${goalDef.title}`,
          scenePurpose: goalDef.title,
          prompt: `根据训练脚本构建${scene.type}场景`,
          learnerId: learner.id,
          trainingGoalId: goal.id,
          scriptId: script.id,
          imageReferences: [],
          sceneConfig: sceneConfig as Prisma.InputJsonValue,
          status: 'SUCCEEDED',
          progress: 100,
          result: {
            previewSeed: `scene-${index + 1}`,
            resolution: '1920 × 960',
            notes: '已按脚本生成训练区域',
          } as Prisma.InputJsonValue,
          providerMode: 'real',
          providerJobId: `job_${learner.id.slice(-8)}_1`,
          attempts: 1,
          isDemo: false,
          createdById: adminId,
          createdAt: taskAt,
          updatedAt: taskAt,
          submittedAt: taskAt,
          completedAt: new Date(taskAt.getTime() + 12 * 60 * 1000),
        },
      })
      createdTasks += 1

      const asset = await tx.sceneAsset.create({
        data: {
          taskId: succeededTask.id,
          name: `${scene.type} · ${goalDef.title}`,
          sceneType: scene.type,
          description: `依据《${scriptName}》生成的训练场景，包含 ${scene.elements.length} 个关键环境元素。`,
          learnerId: learner.id,
          trainingGoalId: goal.id,
          scriptId: script.id,
          sourceType: 'SCRIPT',
          tags: [scene.type, '训练脚本', '场景生成'],
          previewSeed: `asset-${index + 1}`,
          isDemo: false,
          note: '',
          createdById: adminId,
          createdAt: new Date(taskAt.getTime() + 13 * 60 * 1000),
          updatedAt: new Date(taskAt.getTime() + 13 * 60 * 1000),
        },
      })
      createdAssets += 1

      await tx.sceneTask.create({
        data: {
          code: `RW-2026-${String(202 + index * 2)}`,
          sourceType: 'TEXT',
          sceneName: `${scene.type}（文字描述）`,
          scenePurpose: goalDef.title,
          prompt: `${scene.type}，${scene.elements.join('、')}，${scene.visual.join('、')}`,
          learnerId: learner.id,
          trainingGoalId: goal.id,
          imageReferences: [],
          sceneConfig: sceneConfig as Prisma.InputJsonValue,
          status: chance(0.25) ? 'DRAFT' : 'SUCCEEDED',
          progress: 0,
          result: null,
          providerMode: 'real',
          isDemo: false,
          createdById: adminId,
          createdAt: new Date(taskAt.getTime() + 3600 * 1000),
          updatedAt: new Date(taskAt.getTime() + 3600 * 1000),
        },
      })

      const sources = ['questionnaire', 'handwriting', 'speech', 'motion', 'interaction'] as const
      const evidences: Prisma.AbilityEvidenceCreateManyInput[] = []
      for (let n = 0; n < 6; n += 1) {
        const source = pick([...sources])
        const dimensionKey = pick([...FUSION_DIMENSION_KEYS])
        const weight =
          (DIMENSION_SOURCE_WEIGHTS[dimensionKey as keyof typeof DIMENSION_SOURCE_WEIGHTS]?.[
            source as 'manual'
          ] as number | undefined) ?? 0.4
        evidences.push({
          learnerId: learner.id,
          assessmentId: assessment.id,
          source,
          dimensionKey,
          score: randScore(2.2, 4.5),
          confidence: round1(0.55 + rand() * 0.37),
          weight: round1(weight),
          features: { origin: source, batch: `b-${index}-${n}` } as Prisma.InputJsonValue,
          summary: `基于${source === 'handwriting' ? '手写样本' : source === 'speech' ? '语音样本' : source === 'motion' ? '动作样本' : source === 'interaction' ? '场景交互' : '问卷结果'}的${FUSION_DIMENSION_LABELS[dimensionKey as keyof typeof FUSION_DIMENSION_LABELS]}维度观察。`,
          generatedBy: 'provider',
          status: 'ACTIVE',
          createdAt: daysAgo(randInt(1, 20), randInt(8, 18)),
        })
      }
      await tx.abilityEvidence.createMany({ data: evidences })
      createdEvidences += evidences.length

      for (let n = 0; n < 2; n += 1) {
        const kind = pick(['handwriting', 'speech', 'motion'])
        const sampleAt = daysAgo(randInt(1, 15), randInt(9, 17))
        await tx.observationSample.create({
          data: {
            learnerId: learner.id,
            assessmentId: assessment.id,
            kind,
            status: 'SUCCEEDED',
            analyzerMode: 'real',
            analyzerId: `${kind}-analyzer`,
            analyzerVersion: 'v1',
            guardianConsent: true,
            consentAt: new Date(sampleAt.getTime() - 3600 * 1000),
            consentById: adminId,
            retentionUntil: daysLater(180),
            rawFeatures: { quality: round1(0.7 + rand() * 0.25) } as Prisma.InputJsonValue,
            warnings: [],
            summary: `${kind === 'handwriting' ? '手写' : kind === 'speech' ? '语音' : '动作'}样本质量良好，已完成特征提取。`,
            isDemo: false,
            createdById: adminId,
            createdAt: sampleAt,
            updatedAt: sampleAt,
          },
        })
      }

      await tx.interactionEvidence.createMany({
        data: [1, 2].map((n) => ({
          learnerId: learner.id,
          sessionId: `session-${learner.id.slice(-6)}-${n}`,
          scriptId: script.id,
          taskId: succeededTask.id,
          stepId: `step_${n}`,
          eventType: n === 1 ? 'TASK_COMPLETED' : 'STEP_COMPLETED',
          metrics: {
            durationSec: randInt(120, 600),
            hintCount: randInt(0, 4),
            completionRate: round1(0.7 + rand() * 0.3),
          } as Prisma.InputJsonValue,
          observationScores: evidences.slice(0, 2).map((item) => ({
            key: item.dimensionKey,
            score: item.score,
          })) as Prisma.InputJsonValue,
          score: randScore(2.6, 4.5),
          confidence: round1(0.6 + rand() * 0.3),
          source: 'interaction',
          idempotencyKey: `${learner.id}:interaction:${n}:${randInt(1000, 9999)}`,
          status: 'ACTIVE',
          createdAt: daysAgo(randInt(0, 10), randInt(9, 18)),
        })),
      })

      await tx.activity.createMany({
        data: [
          { type: 'LEARNER', title: '学员档案已建立', detail: `${name} · ${code}`, link: `/learners/${learner.id}`, actorId: adminId, at: createdAt },
          { type: 'PROFILE', title: '能力画像已生成并确认', detail: `${name} · ${summary.slice(0, 24)}…`, link: `/profiles/${learner.id}`, actorId: adminId, at: profileAt },
          { type: 'GOAL', title: '训练目标已创建', detail: `${name} · ${goalDef.title}`, link: `/goals?learner=${learner.id}`, actorId: adminId, at: goalAt },
          { type: 'SCRIPT', title: '训练脚本已确认', detail: `${name} · ${scriptName}`, link: `/scripts/${script.id}`, actorId: adminId, at: scriptAt },
          { type: 'ASSET', title: '场景资产已归档', detail: `${name} · ${asset.name}`, link: `/assets/${asset.id}`, actorId: adminId, at: new Date(taskAt.getTime() + 14 * 60 * 1000) },
        ],
      })

      return { learnerId: learner.id, profileId: profile.id }
    })

    void result
    createdLearners += 1
    createdProfiles += 1
  }

  console.log(
    `完成：学员 ${createdLearners}，画像 ${createdProfiles}，任务 ${createdTasks}，资产 ${createdAssets}，证据 ${createdEvidences}`,
  )
}

main()
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
