export type ErrorCode =
  | 'AUTH_REQUIRED'
  | 'SESSION_EXPIRED'
  | 'INVALID_CREDENTIALS'
  | 'ACCOUNT_DISABLED'
  | 'LOGIN_LOCKED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'VALIDATION_ERROR'
  | 'CONFLICT'
  | 'PROFILE_MONTHLY_DATA_REQUIRED'
  | 'MONTHLY_PROFILE_REFRESH_FAILED'
  | 'INVALID_STATUS_TRANSITION'
  | 'SCRIPT_NOT_CONFIRMED'
  | 'UPLOAD_TOO_LARGE'
  | 'UPLOAD_EXPIRED'
  | 'UNSUPPORTED_FILE_TYPE'
  | 'UNSUPPORTED_MEDIA_TYPE'
  | 'GUARDIAN_CONSENT_REQUIRED'
  | 'RATE_LIMITED'
  | 'PROVIDER_NOT_CONFIGURED'
  | 'PROVIDER_ERROR'
  | 'PROVIDER_TIMEOUT'
  | 'PROVIDER_INVALID_RESPONSE'
  | 'PROVIDER_MODE_CHANGED'
  | 'SCENE_ENDPOINT_INVALID'
  | 'SCENE_ENDPOINT_UNAVAILABLE'
  | 'SCENE_AUTH_FAILED'
  | 'SCENE_QUOTA_EXHAUSTED'
  | 'SCENE_RATE_LIMITED'
  | 'SCENE_SERVICE_UNAVAILABLE'
  | 'SCENE_INPUT_REJECTED'
  | 'SCENE_NETWORK_ERROR'
  | 'SCENE_PROMPT_MISSING'
  | 'REFERENCE_MISSING'
  | 'REFERENCE_READ_FAILED'
  | 'REFERENCE_UPLOAD_REJECTED'
  | 'REFERENCE_UPLOAD_UNAVAILABLE'
  | 'REFERENCE_UPLOAD_INVALID_RESPONSE'
  | 'TASK_JOB_ID_MISSING'
  | 'TASK_SUBMIT_TIMEOUT'
  | 'TASK_TIMEOUT'
  | 'ORIGIN_NOT_ALLOWED'
  | 'UPSTREAM_ERROR'
  | 'TOO_LARGE'
  | 'INTERNAL_ERROR'

export class AppError extends Error {
  readonly statusCode: number
  readonly code: ErrorCode
  readonly details?: unknown

  constructor(statusCode: number, code: ErrorCode, message: string, details?: unknown) {
    super(message)
    this.name = 'AppError'
    this.statusCode = statusCode
    this.code = code
    this.details = details
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError
}

export const authRequired = () =>
  new AppError(401, 'AUTH_REQUIRED', '请先登录后再访问该资源')

export const sessionExpired = () =>
  new AppError(401, 'SESSION_EXPIRED', '登录状态已失效，请重新登录')

export const forbidden = (message = '当前账号没有执行该操作的权限') =>
  new AppError(403, 'FORBIDDEN', message)

export const notFound = (message = '未找到对应的资源') =>
  new AppError(404, 'NOT_FOUND', message)

export const badRequest = (message: string, details?: unknown) =>
  new AppError(400, 'VALIDATION_ERROR', message, details)

export const conflict = (message: string, details?: unknown) =>
  new AppError(409, 'CONFLICT', message, details)

export const invalidTransition = (message: string) =>
  new AppError(409, 'INVALID_STATUS_TRANSITION', message)

export const providerNotConfigured = (service: string) =>
  new AppError(
    503,
    'PROVIDER_NOT_CONFIGURED',
    `${service}尚未配置真实服务地址或鉴权信息，请联系管理员完成配置后再试`,
  )

export const providerError = (service: string, detail?: string) =>
  new AppError(
    502,
    'PROVIDER_ERROR',
    `${service}暂时不可用${detail ? `：${detail}` : '，请稍后重试'}`,
  )

export const providerInvalidResponse = (service: string) =>
  new AppError(502, 'PROVIDER_INVALID_RESPONSE', `${service}返回了无法识别的数据结构`)

export const providerTimeout = (service: string) =>
  new AppError(504, 'PROVIDER_TIMEOUT', `${service}请求超时，请稍后重试`)

export const guardianConsentRequired = () =>
  new AppError(
    403,
    'GUARDIAN_CONSENT_REQUIRED',
    '上传儿童多模态证据前必须取得监护人同意',
  )

export const uploadExpired = () =>
  new AppError(410, 'UPLOAD_EXPIRED', '该文件已超过保留期限，内容不可再读取')
