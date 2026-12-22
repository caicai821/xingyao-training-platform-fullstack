-- 旧版演示种子把「场景任务」的 SceneConfig 结构写进了训练脚本，
-- 缺少 ScriptSceneConfig 必需的 stepCount/duration/promptStyle/environmentPrefs，
-- 前台读取 environmentPrefs.length 时会导致脚本详情页整页崩溃。
-- 这里只补齐缺失字段（已有键值优先保留），让历史脚本恢复为当前契约结构。
UPDATE "training_scripts" AS t
SET "sceneConfig" = jsonb_build_object(
    'theme', '',
    'sceneType', '幼儿园教室',
    'complexity', '适中',
    'stepCount', CASE
      WHEN jsonb_typeof(t."steps") = 'array' THEN jsonb_array_length(t."steps")
      ELSE 4
    END,
    'duration', GREATEST(
      CASE WHEN jsonb_typeof(t."steps") = 'array' THEN jsonb_array_length(t."steps") ELSE 4 END * 4,
      10
    ),
    'promptStyle', '口头提示',
    'environmentPrefs', COALESCE(t."sceneConfig" -> 'keyElements', '[]'::jsonb),
    'avoidElements', '[]'::jsonb
  ) || t."sceneConfig"
WHERE jsonb_typeof(t."sceneConfig") = 'object'
  AND NOT (t."sceneConfig" ? 'environmentPrefs');
