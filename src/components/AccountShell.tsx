import type { ReactNode } from 'react'
import {
  Activity,
  BadgePercent,
  Download,
  Heart,
  LogOut,
  TriangleAlert,
  UserRound,
  WalletCards,
} from 'lucide-react'
import { Link } from '@tanstack/react-router'

const links = [
  { label: 'Dados do perfil', path: '/profile', Icon: UserRound },
  { label: 'Carteiras', path: '/wallets', Icon: WalletCards },
  { label: 'Atividade', path: '#', Icon: Activity },
  { label: 'Lista de interesse', path: '#', Icon: Heart },
  { label: 'Ofertas', path: '#', Icon: BadgePercent },
  { label: 'Arquivos baixados', path: '#', Icon: Download },
  { label: 'Suporte', path: '#', Icon: TriangleAlert },
]

export function AccountShell({ active, children }: { active: string; children: ReactNode }) {
  return (
    <div className="account-shell">
      <aside className="account-menu">
        <h2>Meu perfil</h2>
        {links.map(({ label, path, Icon }) => (
          <Link
            key={label}
            to={path}
            className={active === label ? 'account-nav active-account' : 'account-nav'}
          >
            <Icon aria-hidden="true" size={16} />
            {label}
          </Link>
        ))}
        <button
          className="logout-link"
          onClick={() => window.dispatchEvent(new Event('kurio-logout'))}
        >
          <LogOut aria-hidden="true" size={16} />
          Sair
        </button>
      </aside>
      <div className="account-content">{children}</div>
    </div>
  )
}
