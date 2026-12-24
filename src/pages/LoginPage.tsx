import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  AlertCircle,
  Eye,
  EyeOff,
  Loader2,
  LockKeyhole,
  Moon,
  ShieldCheck,
  Sun,
  UserRound,
} from 'lucide-react'
import loginFamily from '@/assets/login-family.webp'
import { BrandMark } from '@/components/brand/BrandMark'
import { Button } from '@/components/ui'
import { useToast } from '@/context/ToastContext'
import { useAppData } from '@/context/AppDataContext'
import { useAuth } from '@/context/AuthContext'
import { useTheme } from '@/context/ThemeContext'
import { authApi } from '@/services/auth'
import { errorMessageOf } from '@/services/http'
import { cn } from '@/lib/utils'

interface LoginErrors {
  username?: string
  password?: string
  displayName?: string
}

const REMEMBER_KEY = 'xingyao.login.username'

/** 仅允许站内相对路径：拒绝 //、/\ 与控制字符，防止登录后被跳转到站外。 */
function safeRedirect(value: string | null | undefined): string | null {
  if (!value || !value.startsWith('/')) return null
  if (value.startsWith('//') || value.startsWith('/\\')) return null
  // 浏览器解析 URL 时会剥离制表/换行等控制字符，提前拒绝以免拼出协议相对地址
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code < 32 || code === 127) return null
  }
  return value
}

function BrandLockup({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <BrandMark className={compact ? 'size-8' : 'size-10'} />
      <span className="min-w-0">
        <span
          className={cn(
            'block font-semibold text-ink-900',
            compact ? 'text-[14px]' : 'text-[15px]',
          )}
        >
          星耀童行
        </span>
        <span className="mt-0.5 block text-[11px] leading-4 text-ink-500">
          3D 场景辅助训练系统
        </span>
      </span>
    </div>
  )
}

function FieldLabel({ children }: { children: ReactNode }) {
  return <span className="mb-1.5 block text-label font-medium text-ink-800">{children}</span>
}

export default function LoginPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const { toast } = useToast()
  const { login, register } = useAuth()
  const { settings, updateSettings } = useAppData()
  const { theme, setTheme } = useTheme()

  const isLive = settings.apiMode === 'live'
  const [username, setUsername] = useState(() => {
    try {
      return window.localStorage.getItem(REMEMBER_KEY) ?? (window.xingyao ? 'admin' : '')
    } catch {
      return ''
    }
  })
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [canRegister, setCanRegister] = useState(false)
  const [registerMode, setRegisterMode] = useState(false)
  const [remember, setRemember] = useState(() => {
    try {
      return Boolean(window.localStorage.getItem(REMEMBER_KEY))
    } catch {
      return false
    }
  })
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [errors, setErrors] = useState<LoginErrors>({})
  const [formError, setFormError] = useState<string | null>(null)

  useEffect(() => {
    if (!isLive) return
    const controller = new AbortController()
    authApi.registrationStatus(controller.signal)
      .then((status) => {
        if (!controller.signal.aborted) setCanRegister(status.canRegister === true)
      })
      .catch(() => {
        if (!controller.signal.aborted) setCanRegister(false)
      })
    return () => controller.abort()
  }, [isLive])

  const redirectTo = (() => {
    const params = new URLSearchParams(location.search)
    // WorkspaceGuard 用 location.state.from 传递深链，作为 ?redirect 的回退。
    const stateFrom = (location.state as { from?: string } | null)?.from
    return safeRedirect(params.get('redirect')) ?? safeRedirect(stateFrom) ?? '/dashboard'
  })()

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return
    const nextErrors: LoginErrors = {}
    if (!username.trim()) nextErrors.username = '请输入账号或手机号'
    if (!password) nextErrors.password = '请输入密码'
    if (registerMode) {
      if (!displayName.trim()) nextErrors.displayName = '请输入姓名'
      if (!/^[a-zA-Z0-9._-]{3,64}$/.test(username.trim())) {
        nextErrors.username = '请输入 3–64 位字母、数字、点、下划线或连字符'
      }
      if (password.length < 8) nextErrors.password = '密码至少 8 位'
    }
    setErrors(nextErrors)
    setFormError(null)
    if (Object.keys(nextErrors).length) return

    setSubmitting(true)
    try {
      if (registerMode) {
        const user = await register(username.trim(), password, displayName.trim())
        setUsername(user.username)
        switchMode(false)
        toast({ title: '注册成功', description: '请输入密码登录工作区。', tone: 'success' })
        return
      }
      await login(username.trim(), password)
      try {
        if (remember) window.localStorage.setItem(REMEMBER_KEY, username.trim())
        else window.localStorage.removeItem(REMEMBER_KEY)
      } catch {
        // ignore storage errors
      }
      toast({ title: '登录成功', description: '正在进入训练工作区。', tone: 'success' })
      navigate(redirectTo, { replace: true })
    } catch (error) {
      setFormError(errorMessageOf(error, registerMode ? '注册失败，请稍后重试' : '登录失败，请检查账号与密码'))
    } finally {
      setSubmitting(false)
    }
  }

  function switchMode(next: boolean) {
    setRegisterMode(next)
    setPassword('')
    setShowPassword(false)
    setErrors({})
    setFormError(null)
  }

  function switchToMock() {
    updateSettings({ apiMode: 'mock' })
    toast({ title: '已切换到演示模式', description: '使用本地数据继续体验。', tone: 'info' })
    navigate('/dashboard', { replace: true })
  }

  return (
    <main className="auth-page relative min-h-dvh bg-canvas text-ink-900">
      <button
        type="button"
        onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
        aria-label={theme === 'dark' ? '切换浅色主题' : '切换深色主题'}
        title={theme === 'dark' ? '切换浅色主题' : '切换深色主题'}
        className="absolute right-5 top-5 z-20 flex size-10 items-center justify-center rounded-full border border-line/70 bg-white/80 text-ink-500 shadow-sm backdrop-blur transition hover:text-ink-800 sm:right-8 sm:top-8"
      >
        {theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
      </button>

      <div className="grid min-h-dvh lg:grid-cols-2">
        <section className="relative hidden overflow-hidden bg-[#feeed9] lg:block">
          <img
            src={loginFamily}
            alt=""
            className="absolute inset-0 h-full w-full object-cover object-[center_42%] [filter:grayscale(0.35)_sepia(0.16)_saturate(0.85)]"
          />
          <div className="relative flex h-full flex-col p-9 xl:p-12">
            <BrandLockup />
          </div>
        </section>

        <section className="flex min-h-dvh flex-col px-5 py-5 sm:px-8 lg:px-12">
          <div className="lg:hidden">
            <BrandLockup compact />
          </div>

          <div className="flex flex-1 items-center justify-center py-8">
            <div className="w-full max-w-[400px]">
              <div>
                <h1 className="text-page font-semibold text-ink-900">
                  {registerMode ? '注册账号' : '登录工作区'}
                </h1>
                <p className="mt-1 text-label leading-5 text-ink-500">
                  {registerMode ? '创建训练指导账号。' : '使用分配给你的账号进入训练工作区。'}
                </p>
              </div>

              <form className="mt-7 space-y-4" onSubmit={handleSubmit} noValidate>
                {registerMode && (
                  <label className="block">
                    <FieldLabel>姓名</FieldLabel>
                    <input
                      value={displayName}
                      onChange={(event) => {
                        setDisplayName(event.target.value)
                        if (errors.displayName) {
                          setErrors((prev) => ({ ...prev, displayName: undefined }))
                        }
                      }}
                      autoComplete="name"
                      maxLength={80}
                      placeholder="请输入姓名"
                      className={cn(
                        'h-11 w-full rounded-xl border bg-white px-3 text-label text-ink-900 placeholder:text-ink-300 focus:outline-none focus:ring-[3px] focus:ring-brand-600/15',
                        errors.displayName ? 'border-danger-300' : 'border-line',
                      )}
                    />
                    {errors.displayName && (
                      <span className="mt-1 flex items-center gap-1 text-caption text-danger-600">
                        <AlertCircle className="size-3.5" /> {errors.displayName}
                      </span>
                    )}
                  </label>
                )}
                <label className="block">
                  <FieldLabel>账号</FieldLabel>
                  <span className="relative block">
                    <UserRound
                      className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-300"
                      strokeWidth={1.8}
                    />
                    <input
                      value={username}
                      onChange={(event) => {
                        setUsername(event.target.value)
                        if (errors.username) setErrors((prev) => ({ ...prev, username: undefined }))
                      }}
                      autoComplete="username"
                      maxLength={registerMode ? 64 : undefined}
                      placeholder={registerMode ? '请输入账号' : '请输入账号或手机号'}
                      className={cn(
                        'h-11 w-full rounded-xl border bg-white pl-9 pr-3 text-label text-ink-900 placeholder:text-ink-300 focus:outline-none focus:ring-[3px] focus:ring-brand-600/15',
                        errors.username ? 'border-danger-300' : 'border-line',
                      )}
                    />
                  </span>
                  {errors.username && (
                    <span className="mt-1 flex items-center gap-1 text-caption text-danger-600">
                      <AlertCircle className="size-3.5" /> {errors.username}
                    </span>
                  )}
                </label>

                <label className="block">
                  <FieldLabel>密码</FieldLabel>
                  <span className="relative block">
                    <LockKeyhole
                      className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-300"
                      strokeWidth={1.8}
                    />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(event) => {
                        setPassword(event.target.value)
                        if (errors.password) setErrors((prev) => ({ ...prev, password: undefined }))
                      }}
                      autoComplete={registerMode ? 'new-password' : 'current-password'}
                      maxLength={registerMode ? 200 : undefined}
                      placeholder={registerMode ? '至少 8 位' : '请输入登录密码'}
                      className={cn(
                        'h-11 w-full rounded-xl border bg-white pl-9 pr-10 text-label text-ink-900 placeholder:text-ink-300 focus:outline-none focus:ring-[3px] focus:ring-brand-600/15',
                        errors.password ? 'border-danger-300' : 'border-line',
                      )}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((value) => !value)}
                      aria-label={showPassword ? '隐藏密码' : '显示密码'}
                      className="absolute right-2 top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded-lg text-ink-300 transition hover:text-ink-600"
                    >
                      {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                    </button>
                  </span>
                  {errors.password && (
                    <span className="mt-1 flex items-center gap-1 text-caption text-danger-600">
                      <AlertCircle className="size-3.5" /> {errors.password}
                    </span>
                  )}
                </label>

                {!registerMode && <div className="flex items-center justify-between text-caption">
                  <label className="flex items-center gap-2 text-ink-600">
                    <input
                      type="checkbox"
                      checked={remember}
                      onChange={(event) => setRemember(event.target.checked)}
                      className="size-4 rounded border-line text-brand-600 accent-brand-600"
                    />
                    记住我
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      toast({
                        title: '忘记密码',
                        description: '请联系管理员重置账号密码。',
                        tone: 'info',
                      })
                    }
                    className="font-medium text-ink-500 transition hover:text-brand-700"
                  >
                    忘记密码？
                  </button>
                </div>}

                {formError && (
                  <div className="flex items-start gap-2 rounded-xl border border-danger-100 bg-danger-50/70 px-3 py-2 text-caption text-danger-600">
                    <AlertCircle className="mt-0.5 size-4 shrink-0" />
                    <span>{formError}</span>
                  </div>
                )}

                <Button
                  type="submit"
                  size="lg"
                  className="h-11 w-full rounded-xl text-label font-medium"
                  disabled={submitting}
                >
                  {submitting ? (
                    <>
                      <Loader2 className="mr-1.5 size-4 animate-spin" /> {registerMode ? '注册中…' : '登录中…'}
                    </>
                  ) : (
                    registerMode ? '注册账号' : '登录'
                  )}
                </Button>
              </form>

              {isLive && (canRegister || registerMode) && (
                <button
                  type="button"
                  className="mx-auto mt-3 block px-3 py-1.5 text-label font-medium text-brand-600 hover:text-brand-700 disabled:opacity-60"
                  disabled={submitting}
                  onClick={() => switchMode(!registerMode)}
                >
                  {registerMode ? '返回登录' : '注册账号'}
                </button>
              )}

              <div className="mt-6 flex items-start gap-2.5 rounded-xl border border-line bg-white/70 px-3.5 py-3 text-caption leading-5 text-ink-500">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-ink-400" />
                <div className="min-w-0">
                  {isLive ? (
                    <>
                      <p>当前工作区使用真实账号。</p>
                      <button
                        type="button"
                        onClick={switchToMock}
                        disabled={submitting}
                        className="mt-1 font-medium text-brand-600 transition hover:text-brand-700 disabled:opacity-60"
                      >
                        切换到演示模式
                      </button>
                    </>
                  ) : (
                    <>
                      <p>演示模式：使用本地数据，修改会保存在当前浏览器。</p>
                      <button
                        type="button"
                        onClick={() => updateSettings({ apiMode: 'live' })}
                        className="mt-1 font-medium text-brand-600 transition hover:text-brand-700"
                      >
                        切换到真实 API 模式
                      </button>
                    </>
                  )}
                </div>
              </div>

              <p className="mt-10 text-center text-caption text-ink-400 sm:text-right">
                © 2026 星耀童行 · 3D 场景辅助训练系统
              </p>
            </div>
          </div>
        </section>
      </div>
    </main>
  )
}
