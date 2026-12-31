import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertCircle, ArrowRight, Loader2, LockKeyhole, ShieldCheck, Sparkles, UserRound } from 'lucide-react'
import { BrandMark } from '@/components/brand/BrandMark'
import { useAuth } from '@/context/AuthContext'
import { useToast } from '@/context/ToastContext'
import { apiRequest, errorMessageOf } from '@/services/http'
import { cn } from '@/lib/utils'

interface FieldProps {
  id: string
  label: string
  value: string
  placeholder: string
  type?: 'text' | 'password'
  hint?: string
  error?: string
  icon: React.ReactNode
  autoComplete?: string
  onChange: (value: string) => void
}

function Field({ id, label, value, placeholder, type = 'text', hint, error, icon, autoComplete, onChange }: FieldProps) {
  return (
    <div>
      <label htmlFor={id} className="text-caption font-medium tracking-[0.03em] text-ink-700">
        {label}
      </label>
      <div className="relative mt-1.5">
        <span className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-[#a89280] [&>svg]:size-[1.0625rem]">
          {icon}
        </span>
        <input
          id={id}
          type={type}
          value={value}
          autoComplete={autoComplete}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          aria-invalid={Boolean(error)}
          className={cn(
            'h-12 w-full rounded-2xl border bg-white/60 pl-10 pr-4 text-label text-[#4b3729] shadow-[inset_0_1px_0_rgba(255,255,255,0.85)] outline-none backdrop-blur-sm transition placeholder:text-[#a89484] focus:bg-white/85 focus:ring-4',
            error
              ? 'border-danger-500/45 focus:border-danger-500 focus:ring-danger-500/10'
              : 'border-white/90 hover:border-white focus:border-[#e7a46b] focus:ring-[#e7a46b]/15',
          )}
        />
      </div>
      {hint && !error && <p className="mt-1 text-caption leading-4 text-[#a28e7e]">{hint}</p>}
      {error && <p role="alert" className="mt-1 text-caption leading-4 text-danger-600">{error}</p>}
    </div>
  )
}

/**
 * 首次启动引导：系统里还没有任何账号时创建首位管理员。
 * 创建成功后直接登录并进入工作区，不需要用户再手动登录一次。
 */
export default function SetupPage({ onDone }: { onDone?: () => void }) {
  const navigate = useNavigate()
  const { toast } = useToast()
  const { login } = useAuth()
  const [displayName, setDisplayName] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  useEffect(() => {
    document.title = '初始化 · 星耀童行 3D场景辅助训练平台'
  }, [])

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setFormError(null)
    const next: Record<string, string> = {}
    if (!displayName.trim()) next.displayName = '请填写使用人姓名'
    if (!username.trim()) next.username = '请设置登录账号'
    else if (username.trim().length < 3) next.username = '账号至少 3 位'
    else if (!/^[a-zA-Z0-9._-]+$/.test(username.trim())) next.username = '账号只能包含字母、数字、点、下划线和连字符'
    if (!password) next.password = '请设置登录密码'
    else if (password.length < 8) next.password = '密码至少 8 位'
    if (confirm !== password) next.confirm = '两次输入的密码不一致'
    setErrors(next)
    if (Object.keys(next).length > 0) return

    setSubmitting(true)
    try {
      await apiRequest('/bootstrap/admin', {
        method: 'POST',
        body: JSON.stringify({
          username: username.trim(),
          password,
          displayName: displayName.trim(),
        }),
      })
      toast({ title: '初始化完成', description: '管理员账号已创建，正在进入工作区', tone: 'success' })
      try {
        await login(username.trim(), password)
      } catch {
        // 自动登录失败不影响初始化结果，交给登录页处理
      }
      onDone?.()
      navigate('/dashboard', { replace: true })
    } catch (cause) {
      setFormError(errorMessageOf(cause, '初始化失败，请稍后重试'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="animate-fade-in relative flex min-h-dvh items-center justify-center overflow-hidden bg-[#f8f2eb] px-5 py-10 text-[#4b3729]">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(900px_680px_at_80%_6%,rgba(255,255,255,0.94),transparent_62%),radial-gradient(760px_560px_at_92%_88%,rgba(207,207,250,0.5),transparent_64%),radial-gradient(640px_520px_at_30%_106%,rgba(255,206,168,0.4),transparent_68%),linear-gradient(128deg,#fbf4ec_0%,#f8f1ec_42%,#eeecfb_100%)]"
      />
      <div aria-hidden="true" className="pointer-events-none absolute -left-28 top-1/3 size-[460px] rounded-full bg-[#ffd7b4]/28 blur-[120px]" />
      <div aria-hidden="true" className="pointer-events-none absolute -right-24 top-1/4 size-[400px] rounded-full bg-[#dfdcff]/40 blur-[110px]" />

      <div className="relative z-10 w-full max-w-[486px]">
        <div className="mb-5 flex items-center gap-3">
          <span className="flex size-12 items-center justify-center rounded-2xl border border-white/80 bg-white/60 shadow-[0_10px_24px_-16px_rgba(109,84,62,0.55)] backdrop-blur-md">
            <BrandMark className="size-10" />
          </span>
          <span>
            <span className="block text-title font-semibold tracking-[0.06em] text-ink-900">星耀童行</span>
            <span className="mt-0.5 block text-caption font-medium tracking-[0.22em] text-ink-400">XINGYAO TONGXING</span>
          </span>
        </div>

        <div className="relative overflow-hidden rounded-panel border border-white/75 bg-[linear-gradient(152deg,rgba(255,255,255,0.82)_0%,rgba(255,255,255,0.6)_46%,rgba(255,255,255,0.46)_100%)] px-6 py-7 shadow-[0_40px_100px_-42px_rgba(102,76,55,0.55),0_10px_28px_-18px_rgba(102,76,55,0.24),inset_0_1px_0_rgba(255,255,255,0.94)] backdrop-blur-[32px] backdrop-saturate-150 sm:px-8">
          <div aria-hidden="true" className="absolute inset-x-12 top-0 h-px bg-gradient-to-r from-transparent via-white to-transparent" />
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#f0ddc9]/90 bg-[#fff8ef]/70 px-3 py-1 text-caption font-medium tracking-[0.06em] text-[#b0713f]">
            <Sparkles className="size-3" strokeWidth={1.8} />
            首次启动 · 创建管理员
          </span>

          <h1 className="mt-3 text-page font-semibold leading-[1.24] tracking-[-0.03em] text-[#4a3527]">
            为这套系统设置第一位使用者
          </h1>
          <p className="mt-1.5 text-caption leading-5 text-[#8d7868]">
            数据保存在本机，账号用于登录本应用。创建后即可开始建立学员档案与训练场景。
          </p>

          <form className="mt-5 space-y-3" onSubmit={submit} noValidate>
            <Field
              id="setup-name"
              label="使用人姓名"
              value={displayName}
              placeholder="例如：张老师"
              icon={<UserRound strokeWidth={1.7} />}
              autoComplete="name"
              error={errors.displayName}
              onChange={(value) => {
                setDisplayName(value)
                if (errors.displayName) setErrors((current) => ({ ...current, displayName: '' }))
              }}
            />
            <Field
              id="setup-username"
              label="登录账号"
              value={username}
              placeholder="字母或数字，3 位以上"
              icon={<ShieldCheck strokeWidth={1.7} />}
              autoComplete="username"
              error={errors.username}
              onChange={(value) => {
                setUsername(value)
                if (errors.username) setErrors((current) => ({ ...current, username: '' }))
              }}
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field
                id="setup-password"
                label="登录密码"
                value={password}
                placeholder="至少 8 位"
                type="password"
                icon={<LockKeyhole strokeWidth={1.7} />}
                autoComplete="new-password"
                error={errors.password}
                onChange={(value) => {
                  setPassword(value)
                  if (errors.password) setErrors((current) => ({ ...current, password: '' }))
                }}
              />
              <Field
                id="setup-confirm"
                label="确认密码"
                value={confirm}
                placeholder="再次输入"
                type="password"
                icon={<LockKeyhole strokeWidth={1.7} />}
                autoComplete="new-password"
                error={errors.confirm}
                onChange={(value) => {
                  setConfirm(value)
                  if (errors.confirm) setErrors((current) => ({ ...current, confirm: '' }))
                }}
              />
            </div>

            {formError && (
              <p role="alert" className="flex items-start gap-1.5 rounded-xl border border-danger-100 bg-danger-50/70 px-3 py-2 text-caption leading-4 text-danger-600">
                <AlertCircle className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.8} />
                {formError}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="group/cta relative mt-1 flex h-12 w-full items-center justify-center gap-2 overflow-hidden rounded-2xl bg-[linear-gradient(135deg,#f0a15f_0%,#e48a45_52%,#d97a37_100%)] text-body font-semibold tracking-[0.04em] text-white shadow-[0_16px_30px_-16px_rgba(196,104,39,0.85),inset_0_1px_0_rgba(255,255,255,0.28)] transition duration-200 motion-safe:hover:-translate-y-0.5 hover:brightness-[1.035] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#e78f4d]/30 motion-safe:active:translate-y-0 disabled:pointer-events-none disabled:opacity-70"
            >
              {submitting ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  正在初始化…
                </>
              ) : (
                <>
                  完成初始化并进入
                  <ArrowRight className="size-4 transition-transform duration-200 motion-safe:group-hover/cta:translate-x-0.5" strokeWidth={2} />
                </>
              )}
            </button>
          </form>

          <p className="mt-4 text-center text-caption leading-4 tracking-[0.02em] text-[#a28e7e]">
            该账号拥有系统管理权限，可后续在「系统设置」中为其他使用者创建账号
          </p>
        </div>
      </div>
    </main>
  )
}
