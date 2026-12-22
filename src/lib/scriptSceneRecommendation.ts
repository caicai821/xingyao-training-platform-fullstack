import { PROFILE_BASIS } from '../../server/src/config/profileBasis'
import type { ScriptSceneRecommendation } from '@/types'

const recommendations = {
  communication: [
    '在需要材料时表达需求或主动求助',
    '安静的活动角，中间一张桌子，常用材料放在可见的托盘上，旁边留出可面向他人交流的位置。',
  ],
  social: [
    '根据观察练习发起或回应互动',
    '布置一个双人活动区，座位相对，共享材料放在两人都能看到的位置，通道通畅。',
  ],
  attention: [
    '在适量提示下持续关注一个任务',
    '布置低干扰的教室一角，主桌只留一套材料，侧边有一个收纳篮，用柔和自然光。',
  ],
  emotion: [
    '借助可见线索识别或表达情绪',
    '布置安静的阅读角，桌上放少量无文字表情卡，旁边留出可休息的位置。',
  ],
  adaptation: [
    '根据提示完成一次活动过渡',
    '布置两个相邻活动区，地面通道清晰，用简单图形标记下一活动的位置。',
  ],
  dailyLiving: [
    '按已记录的支持方式完成一项自理任务',
    '布置简洁的生活练习区，常用物品沿桌面按使用顺序放置，采用易辨认的收纳容器。',
  ],
  cognition: [
    '用可见材料进行分类或解决简单问题',
    '布置明亮整洁的桌面活动区，摆放一小组颜色和形状可区分的物件及两个托盘。',
  ],
  learning: [
    '参与一项短时学习活动并完成约定任务',
    '布置小型学习角，桌面只放当前活动材料，窗边有柔和光线，周围保持整洁。',
  ],
  motorCoordination: [
    '练习与观察对应的移动或动作协调任务',
    '布置有软垫的宽敞活动区，路径清晰，保留足够活动空间。',
  ],
  sensoryPerception: [
    '在可控的感官环境下参与活动',
    '布置低饱和、柔光的活动区，保留一个安静休息角，减少反光和杂乱摆设。',
  ],
  executiveFunction: [
    '借助线索完成一个多步骤任务',
    '布置桌面工作区，用从左到右的材料托盘区分任务阶段，并预留成品摆放区。',
  ],
  peerPlay: [
    '在共同材料的游戏里练习轮流或合作',
    '布置可围坐的积木游戏角，中央放共享材料托盘，两侧保留同等大小的操作空间。',
  ],
} satisfies Record<keyof typeof PROFILE_BASIS, [string, string]>

export function recommendScene({ name, text }: { name: string; text: string }): ScriptSceneRecommendation {
  const dimension = (Object.keys(PROFILE_BASIS) as Array<keyof typeof PROFILE_BASIS>)
    .find((key) => PROFILE_BASIS[key].name === name)
  const [goal, layout] = dimension ? recommendations[dimension] : [
    '练习观察记录里的任务',
    '布置清晰、低干扰的练习区，准备记录中使用过的材料。',
  ]
  return { dimension: name, evidenceText: text, goal, layout }
}
