import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import axios from 'axios'
import { UserRound } from 'lucide-react'
import { AccountShell } from './AccountShell'
import {
  getProfile,
  getSession,
  saveProfile,
  type ProfileUpdate,
  type SessionResponse,
} from '../api'

type ProfileForm = ProfileUpdate
type FieldErrors = Partial<Record<keyof ProfileForm, string>>
const emptyForm: ProfileForm = {
  displayName: '',
  username: '',
  email: '',
  ensName: '',
  walletAlias: '',
  avatar: '',
  currentPassword: '',
  newPassword: '',
  confirmPassword: '',
}

export default function ProfileScreen() {
  const client = useQueryClient()
  const navigate = useNavigate({ from: '/profile' })
  const session = useQuery({
    queryKey: ['session'],
    queryFn: getSession,
    staleTime: 0,
    refetchOnMount: 'always',
  })
  const userId = session.data?.user?.id
  const profile = useQuery({
    queryKey: ['profile', userId],
    queryFn: getProfile,
    enabled: Boolean(userId),
  })
  const [form, setForm] = useState<ProfileForm>(emptyForm)
  const [errors, setErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState('')
  const [avatarBusy, setAvatarBusy] = useState(false)

  // Hydrate the controlled form after the profile query resolves.
  useEffect(() => {
    if (profile.data) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setForm((current) => ({
        ...emptyForm,
        ...current,
        ...profile.data,
        ensName: profile.data.ensName ?? '',
        walletAlias: profile.data.walletAlias ?? '',
        avatar: profile.data.avatar ?? '',
        currentPassword: '',
        newPassword: '',
        confirmPassword: '',
      }))
    }
  }, [profile.data])

  const update = useMutation({
    mutationFn: saveProfile,
    onSuccess: async (updated) => {
      client.setQueryData(['profile', updated.id], updated)
      client.setQueryData<SessionResponse>(['session'], (previous) =>
        previous?.authenticated ? { ...previous, user: updated } : previous
      )
      window.dispatchEvent(new CustomEvent('kurio-toast', { detail: 'Perfil salvo com sucesso.' }))
      await navigate({
        to: '/',
        search: { tab: 'all', sort: 'recent', page: 1, minPrice: 0.02, maxPrice: 12.3 },
      })
    },
    onError: (error) => {
      if (axios.isAxiosError<{ message?: string; fieldErrors?: FieldErrors }>(error)) {
        setErrors(error.response?.data.fieldErrors ?? {})
        setFormError(
          error.response?.data.message ??
            'Não foi possível salvar o perfil. Verifique sua conexão e tente novamente.'
        )
      } else setFormError('Não foi possível salvar o perfil. Tente novamente.')
    },
  })

  const change = (key: keyof ProfileForm, value: string) => {
    setForm((previous) => ({ ...previous, [key]: value }))
    setErrors((previous) => ({ ...previous, [key]: undefined }))
    setFormError('')
  }

  const changeAvatar = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setErrors((previous) => ({ ...previous, avatar: 'Escolha um arquivo de imagem.' }))
      return
    }
    if (file.size > 2 * 1024 * 1024) {
      setErrors((previous) => ({ ...previous, avatar: 'A imagem deve ter no máximo 2 MB.' }))
      return
    }
    const reader = new FileReader()
    setAvatarBusy(true)
    reader.onload = () => {
      change('avatar', String(reader.result ?? ''))
      setAvatarBusy(false)
    }
    reader.onerror = () => {
      setErrors((previous) => ({ ...previous, avatar: 'Não foi possível ler essa imagem.' }))
      setAvatarBusy(false)
    }
    reader.readAsDataURL(file)
  }

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const next: FieldErrors = {}
    const displayName = String(form.displayName ?? '').trim()
    const username = String(form.username ?? '').trim()
    const email = String(form.email ?? '').trim()
    const ensName = String(form.ensName ?? '').trim()
    const walletAlias = String(form.walletAlias ?? '').trim()
    if (!displayName) next.displayName = 'Informe seu nome de exibição.'
    else if (displayName.length > 50) next.displayName = 'Use no máximo 50 caracteres.'
    if (!/^[a-zA-Z0-9_]{3,30}$/.test(username))
      next.username = 'Use de 3 a 30 letras, números ou sublinhados.'
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) next.email = 'Informe um e-mail válido.'
    if (!ensName) next.ensName = 'Informe seu nome ENS.'
    if (!walletAlias) next.walletAlias = 'Informe o apelido da carteira.'
    if (errors.avatar) next.avatar = errors.avatar
    const changingPassword = Boolean(
      form.currentPassword || form.newPassword || form.confirmPassword
    )
    if (changingPassword) {
      if (!form.currentPassword) next.currentPassword = 'Informe sua senha atual.'
      if (!form.newPassword || form.newPassword.length < 8)
        next.newPassword = 'A nova senha deve ter pelo menos 8 caracteres.'
      if (form.newPassword !== form.confirmPassword)
        next.confirmPassword = 'As senhas não coincidem.'
    }
    setErrors(next)
    if (Object.keys(next).length) {
      setFormError('Revise os campos destacados para salvar o perfil.')
      return
    }
    setFormError('')
    const payload = { ...form, displayName, username, email, ensName, walletAlias }
    if (!changingPassword) {
      delete payload.currentPassword
      delete payload.newPassword
      delete payload.confirmPassword
    }
    update.mutate(payload)
  }

  if (!session.data?.authenticated)
    return (
      <main className="empty cart-empty">
        <UserRound />
        <h2>Entre para acessar seu perfil</h2>
        <button
          className="button primary"
          onClick={() => window.dispatchEvent(new Event('kurio-auth-request'))}
        >
          Entrar
        </button>
      </main>
    )

  const field = (key: keyof ProfileForm, label: string, type = 'text', required = true) => (
    <label className="field-label" htmlFor={`profile-${key}`}>
      {label}
      {required && (
        <>
          {' '}
          <i>*</i>
        </>
      )}
      <input
        id={`profile-${key}`}
        type={type}
        autoComplete={
          key === 'currentPassword' || key === 'newPassword' || key === 'confirmPassword'
            ? 'new-password'
            : undefined
        }
        value={form[key] ?? ''}
        required={required}
        aria-invalid={Boolean(errors[key])}
        aria-describedby={errors[key] ? `profile-error-${key}` : undefined}
        onChange={(event) => change(key, event.target.value)}
      />
      {errors[key] && (
        <span className="field-error" id={`profile-error-${key}`} role="alert">
          {errors[key]}
        </span>
      )}
    </label>
  )

  return (
    <main className="account-page">
      <AccountShell active="Dados do perfil">
        <h2>Perfil do colecionador</h2>
        <form className="profile-form" noValidate onSubmit={submit}>
          {field('displayName', 'Nome de exibição')}
          {field('username', 'Nome de usuário')}
          {field('email', 'E-mail', 'email')}
          <label className="field-label" htmlFor="profile-ensName">
            Nome ENS <i>*</i>
            <div className="ens-field">
              <select aria-label="Sufixo ENS" disabled>
                <option>.eth</option>
              </select>
              <input
                id="profile-ensName"
                value={form.ensName}
                aria-invalid={Boolean(errors.ensName)}
                aria-describedby={errors.ensName ? 'profile-error-ensName' : undefined}
                onChange={(event) => change('ensName', event.target.value)}
              />
            </div>
            {errors.ensName && (
              <span className="field-error" id="profile-error-ensName" role="alert">
                {errors.ensName}
              </span>
            )}
          </label>
          {field('walletAlias', 'Apelido da carteira')}
          <div className="field-label">
            <span>Avatar</span>
            <div className="avatar-actions">
              <div className="avatar">
                {form.avatar ? (
                  <img src={form.avatar} alt="Prévia do avatar" />
                ) : (
                  <UserRound aria-hidden="true" />
                )}
              </div>
              <label className="button primary upload-button">
                Alterar
                <input
                  id="profile-avatar"
                  type="file"
                  accept="image/*"
                  hidden
                  aria-invalid={Boolean(errors.avatar)}
                  aria-describedby={errors.avatar ? 'profile-error-avatar' : undefined}
                  onChange={changeAvatar}
                />
              </label>
              <button type="button" className="plain-btn" onClick={() => change('avatar', '')}>
                Remover
              </button>
            </div>
            {errors.avatar && (
              <span className="field-error" id="profile-error-avatar" role="alert">
                {errors.avatar}
              </span>
            )}
          </div>
          <div className="password-fields">
            <h3>Alterar senha</h3>
            {field('currentPassword', 'Senha atual', 'password', false)}
            {field('newPassword', 'Nova senha', 'password', false)}
            {field('confirmPassword', 'Confirmar nova senha', 'password', false)}
          </div>
          <div className="profile-save-area">
            {formError && (
              <p className="form-error" role="alert">
                {formError}
              </p>
            )}
            <button
              className="button primary save-account"
              type="submit"
              disabled={update.isPending || avatarBusy}
            >
              {update.isPending || avatarBusy ? 'Salvando…' : 'Salvar'}
            </button>
          </div>
        </form>
      </AccountShell>
    </main>
  )
}
