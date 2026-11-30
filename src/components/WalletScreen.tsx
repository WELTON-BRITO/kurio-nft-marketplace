import { useState, type FormEvent } from 'react'
import axios from 'axios'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Wallet as WalletIcon, UserRound } from 'lucide-react'
import {
  createWallet,
  deleteWallet,
  getSession,
  getWallets,
  updateWallet,
  type WalletRecord,
} from '../api'
import { AccountShell } from './AccountShell'

type WalletForm = {
  displayName: string
  alias: string
  network: string
  profileName: string
  address: string
  type: WalletRecord['type']
  referralCode: string
  email: string
  ensName: string
  sameAsPrimary: boolean
  primary: boolean
}
type WalletErrors = Partial<Record<keyof WalletForm, string>>
const emptyForm: WalletForm = {
  displayName: '',
  alias: '',
  network: 'Ethereum',
  profileName: '',
  address: '',
  type: 'MetaMask',
  referralCode: '',
  email: '',
  ensName: '',
  sameAsPrimary: false,
  primary: false,
}
function validAddress(network: string, address: string) {
  return network === 'Solana'
    ? /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)
    : /^0x[a-fA-F0-9]{40}$/.test(address)
}
function validate(form: WalletForm): WalletErrors {
  const errors: WalletErrors = {}
  if (!form.displayName.trim()) errors.displayName = 'Informe o nome de exibição.'
  else if (form.displayName.trim().length > 50) errors.displayName = 'Use no máximo 50 caracteres.'
  if (!form.alias.trim()) errors.alias = 'Informe o apelido da carteira.'
  if (!form.profileName.trim()) errors.profileName = 'Informe o nome do perfil.'
  if (!['Ethereum', 'Polygon', 'Solana'].includes(form.network))
    errors.network = 'Selecione uma rede válida.'
  if (!validAddress(form.network, form.address.trim()))
    errors.address =
      form.network === 'Solana'
        ? 'Informe um endereço Solana válido.'
        : 'Informe um endereço EVM válido com 40 caracteres hexadecimais.'
  if (!form.type) errors.type = 'Selecione um tipo de carteira.'
  if (!form.referralCode.trim()) errors.referralCode = 'Informe o código de indicação.'
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim()))
    errors.email = 'Informe um e-mail válido.'
  if (!form.ensName.trim()) errors.ensName = 'Informe o nome ENS.'
  else if (!/^(?:[a-z0-9-]+\.)+eth$/i.test(form.ensName.trim()))
    errors.ensName = 'Informe um nome ENS válido terminado em .eth.'
  return errors
}
function serverErrors(error: unknown) {
  if (!axios.isAxiosError<{ message?: string; fieldErrors?: WalletErrors }>(error))
    return {
      message: 'Não foi possível salvar a carteira. Tente novamente.',
      fields: {} as WalletErrors,
    }
  return {
    message:
      error.response?.data?.message ??
      'Não foi possível salvar a carteira. Confira os dados e tente novamente.',
    fields: error.response?.data?.fieldErrors ?? {},
  }
}

export default function WalletScreen() {
  const client = useQueryClient()
  const session = useQuery({
    queryKey: ['session'],
    queryFn: getSession,
    staleTime: 0,
    refetchOnMount: 'always',
  })
  const id = session.data?.user?.id
  const wallets = useQuery({
    queryKey: ['wallets', id],
    queryFn: getWallets,
    enabled: Boolean(session.data?.authenticated && id),
  })
  const [form, setForm] = useState<WalletForm>(() => ({
    ...emptyForm,
    displayName: session.data?.user?.displayName ?? '',
    profileName: session.data?.user?.displayName ?? '',
    email: session.data?.user?.email ?? '',
    ensName: session.data?.user?.ensName ?? '',
  }))
  const [editing, setEditing] = useState<string | null>(null)
  const [errors, setErrors] = useState<WalletErrors>({})
  const [formError, setFormError] = useState('')
  const walletKey = ['wallets', id] as const
  const primaryWallet = wallets.data?.find((item) => item.primary)
  const save = useMutation({
    mutationFn: (value: WalletForm) =>
      editing ? updateWallet(editing, value) : createWallet(value),
    onSuccess: (saved) => {
      client.setQueryData<WalletRecord[]>(walletKey, (current) => {
        const remaining = (current ?? [])
          .filter((wallet) => wallet.id !== saved.id)
          .map((wallet) => (saved.primary ? { ...wallet, primary: false } : wallet))
        return [...remaining, saved]
      })
      void client.invalidateQueries({ queryKey: walletKey, exact: true })
      setForm({
        ...emptyForm,
        displayName: session.data?.user?.displayName ?? '',
        profileName: session.data?.user?.displayName ?? '',
        email: session.data?.user?.email ?? '',
        ensName: session.data?.user?.ensName ?? '',
      })
      setEditing(null)
      setErrors({})
      setFormError('')
    },
    onError: (error) => {
      const result = serverErrors(error)
      setErrors(result.fields)
      setFormError(result.message)
      if (axios.isAxiosError(error) && error.response?.status === 401) {
        localStorage.setItem('kurio-resume-path', '/wallets')
        window.dispatchEvent(new Event('kurio-auth-request'))
      }
    },
  })
  const remove = useMutation({
    mutationFn: deleteWallet,
    onSuccess: async (_result, walletId) => {
      client.setQueryData<WalletRecord[]>(
        walletKey,
        (current) => current?.filter((wallet) => wallet.id !== walletId) ?? []
      )
      await client.invalidateQueries({ queryKey: walletKey, exact: true })
    },
  })

  const change = (key: keyof WalletForm, value: string | boolean) => {
    setForm((current) => ({ ...current, [key]: value }))
    setErrors((current) => ({ ...current, [key]: undefined }))
    setFormError('')
  }
  const togglePrimaryProfile = (checked: boolean) => {
    if (!checked || !primaryWallet) {
      change('sameAsPrimary', false)
      return
    }
    setForm((current) => ({
      ...current,
      sameAsPrimary: true,
      displayName: primaryWallet.displayName,
      profileName: primaryWallet.profileName ?? primaryWallet.displayName,
      referralCode: primaryWallet.referralCode ?? '',
      email: primaryWallet.email ?? session.data?.user?.email ?? '',
      ensName: primaryWallet.ensName ?? session.data?.user?.ensName ?? '',
    }))
    setErrors((current) => ({
      ...current,
      sameAsPrimary: undefined,
      displayName: undefined,
      profileName: undefined,
      referralCode: undefined,
      email: undefined,
      ensName: undefined,
    }))
    setFormError('')
  }
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const fieldErrors = validate(form)
    if (Object.keys(fieldErrors).length) {
      setErrors(fieldErrors)
      setFormError('Revise os campos destacados antes de salvar.')
      return
    }
    setErrors({})
    setFormError('')
    save.mutate({ ...form, primary: form.primary || (!editing && !primaryWallet) })
  }
  const startEditing = (wallet: WalletRecord) => {
    setEditing(wallet.id)
    setForm({
      ...emptyForm,
      displayName: wallet.displayName,
      alias: wallet.alias,
      network: wallet.network,
      profileName: wallet.profileName ?? wallet.displayName,
      address: wallet.address,
      type: wallet.type,
      referralCode: wallet.referralCode ?? '',
      email: wallet.email ?? session.data?.user?.email ?? '',
      ensName: wallet.ensName ?? '',
      sameAsPrimary: wallet.sameAsPrimary ?? false,
      primary: wallet.primary,
    })
    setErrors({})
    setFormError('')
    save.reset()
  }
  const cancelEditing = () => {
    setEditing(null)
    setForm({
      ...emptyForm,
      displayName: session.data?.user?.displayName ?? '',
      profileName: session.data?.user?.displayName ?? '',
      email: session.data?.user?.email ?? '',
      ensName: session.data?.user?.ensName ?? '',
    })
    setErrors({})
    setFormError('')
    save.reset()
  }
  const field = (
    key: keyof Pick<
      WalletForm,
      'displayName' | 'alias' | 'profileName' | 'address' | 'referralCode' | 'email' | 'ensName'
    >,
    label: string,
    type = 'text',
    placeholder?: string
  ) => (
    <label className="field-label" htmlFor={`wallet-${key}`}>
      {label} *
      <input
        id={`wallet-${key}`}
        type={type}
        value={form[key]}
        placeholder={placeholder}
        required
        aria-invalid={Boolean(errors[key])}
        aria-describedby={errors[key] ? `wallet-error-${key}` : undefined}
        onChange={(event) => change(key, event.target.value)}
      />
      {errors[key] && (
        <span className="field-error" id={`wallet-error-${key}`} role="alert">
          {errors[key]}
        </span>
      )}
    </label>
  )

  if (session.isLoading)
    return (
      <main className="account-page">
        <p role="status">Carregando sessão…</p>
      </main>
    )
  if (session.isError)
    return (
      <main className="account-page">
        <p className="form-error" role="alert">
          Não foi possível verificar sua sessão. Atualize a página ou tente novamente.
        </p>
      </main>
    )
  if (!session.data?.authenticated)
    return (
      <main className="empty cart-empty">
        <UserRound />
        <h2>Entre para gerenciar suas carteiras</h2>
        <button
          className="button primary"
          onClick={() => {
            localStorage.setItem('kurio-resume-path', '/wallets')
            window.dispatchEvent(new Event('kurio-auth-request'))
          }}
        >
          Entrar
        </button>
      </main>
    )
  return (
    <main className="account-page">
      <AccountShell active="Carteiras">
        <div className="wallets-header">
          <div>
            <h2>Carteiras cadastradas</h2>
            <p>Gerencie as carteiras que podem ser usadas no pagamento.</p>
          </div>
        </div>
        <form className="wallet-form" onSubmit={submit} noValidate>
          {field('displayName', 'Nome de exibição')}
          {field('alias', 'Apelido da carteira')}
          <label className="field-label" htmlFor="wallet-network">
            Rede *
            <select
              id="wallet-network"
              value={form.network}
              aria-invalid={Boolean(errors.network)}
              aria-describedby={errors.network ? 'wallet-error-network' : undefined}
              onChange={(event) => change('network', event.target.value)}
            >
              <option>Ethereum</option>
              <option>Polygon</option>
              <option>Solana</option>
            </select>
            {errors.network && (
              <span className="field-error" id="wallet-error-network" role="alert">
                {errors.network}
              </span>
            )}
          </label>
          {field('profileName', 'Nome do perfil')}
          {field('address', 'Endereço da carteira', 'text', '0x...')}
          <label className="field-label" htmlFor="wallet-type">
            Tipo de carteira *
            <select
              id="wallet-type"
              value={form.type}
              aria-invalid={Boolean(errors.type)}
              aria-describedby={errors.type ? 'wallet-error-type' : undefined}
              onChange={(event) => change('type', event.target.value as WalletRecord['type'])}
            >
              <option>MetaMask</option>
              <option>WalletConnect</option>
              <option>Coinbase Wallet</option>
            </select>
            {errors.type && (
              <span className="field-error" id="wallet-error-type" role="alert">
                {errors.type}
              </span>
            )}
          </label>
          {field('referralCode', 'Código de indicação')}
          {field('email', 'E-mail', 'email')}
          {field('ensName', 'Nome ENS')}
          {primaryWallet && !form.primary && (
            <label className="field-label wallet-primary-choice">
              <input
                type="checkbox"
                checked={form.sameAsPrimary}
                aria-invalid={Boolean(errors.sameAsPrimary)}
                aria-describedby={errors.sameAsPrimary ? 'wallet-error-sameAsPrimary' : undefined}
                onChange={(event) => togglePrimaryProfile(event.target.checked)}
              />{' '}
              Igual à carteira principal — usar os mesmos dados de perfil
              {errors.sameAsPrimary && (
                <span className="field-error" id="wallet-error-sameAsPrimary" role="alert">
                  {errors.sameAsPrimary}
                </span>
              )}
            </label>
          )}
          <label className="field-label wallet-primary-choice">
            <input
              type="checkbox"
              checked={form.primary}
              onChange={(event) => {
                change('primary', event.target.checked)
                if (event.target.checked) change('sameAsPrimary', false)
              }}
            />{' '}
            Definir como carteira principal
          </label>
          {formError && (
            <p className="form-error" role="alert">
              {formError}
            </p>
          )}
          {remove.isError && (
            <p className="form-error" role="alert">
              {serverErrors(remove.error).message}
            </p>
          )}
          <div>
            <button className="button primary" disabled={save.isPending || wallets.isLoading}>
              {save.isPending ? 'Salvando…' : editing ? 'Atualizar carteira' : 'Adicionar carteira'}
            </button>
            {editing && (
              <button type="button" className="plain-btn" onClick={cancelEditing}>
                Cancelar edição
              </button>
            )}
          </div>
        </form>
        {wallets.isLoading ? (
          <p role="status">Carregando carteiras…</p>
        ) : wallets.isError ? (
          <div role="alert">
            Não foi possível carregar as carteiras.{' '}
            <button onClick={() => void wallets.refetch()}>Tentar novamente</button>
          </div>
        ) : (
          <div className="saved-wallet-list">
            {wallets.data?.map((item) => (
              <article className="saved-wallet" key={item.id}>
                <WalletIcon />
                <div>
                  <b>
                    {item.alias}
                    {item.primary ? ' · Principal' : ' · Secundária'}
                  </b>
                  <span>
                    {item.displayName} · {item.profileName ?? item.displayName} · {item.network} ·{' '}
                    {item.type}
                  </span>
                  <span>
                    {item.address}
                    {item.ensName ? ` · ${item.ensName}` : ''}
                  </span>
                  <span>
                    {item.email ?? ''}
                    {item.referralCode ? ` · ${item.referralCode}` : ''}
                  </span>
                </div>
                <button className="plain-btn" onClick={() => startEditing(item)}>
                  Editar
                </button>
                <button
                  className="plain-btn"
                  disabled={remove.isPending}
                  onClick={() => remove.mutate(item.id)}
                >
                  Remover
                </button>
              </article>
            ))}
          </div>
        )}
      </AccountShell>
    </main>
  )
}
