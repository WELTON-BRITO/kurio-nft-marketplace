import '../social-links.css'

const socialLinks = [
  {
    name: 'Facebook',
    href: 'https://www.facebook.com',
    icon: (
      <path d="M13.5 8H16V4.5h-3c-3.1 0-5 1.9-5 5.2V12H5v3.5h3V24h3.8v-8.5h3.1l.5-3.5h-3.6V9.9c0-1.1.3-1.9 1.7-1.9Z" />
    ),
  },
  {
    name: 'Instagram',
    href: 'https://www.instagram.com',
    icon: (
      <>
        <rect x="3" y="3" width="18" height="18" rx="5" />
        <circle cx="12" cy="12" r="4" />
        <circle cx="18" cy="6" r="1" fill="currentColor" stroke="none" />
      </>
    ),
  },
  {
    name: 'Twitter',
    href: 'https://twitter.com',
    icon: (
      <path d="M23.5 4.7a9.3 9.3 0 0 1-2.7.8 4.7 4.7 0 0 0 2.1-2.6 9.4 9.4 0 0 1-3 1.1 4.7 4.7 0 0 0-8 4.3 13.3 13.3 0 0 1-9.7-4.9 4.7 4.7 0 0 0 1.5 6.3 4.7 4.7 0 0 1-2.1-.6v.1a4.7 4.7 0 0 0 3.8 4.6 4.7 4.7 0 0 1-2.1.1 4.7 4.7 0 0 0 4.4 3.3A9.4 9.4 0 0 1 1 19.2a13.2 13.2 0 0 0 7.2 2.1c8.7 0 13.4-7.2 13.4-13.4v-.6a9.5 9.5 0 0 0 2.3-2.4Z" />
    ),
  },
  {
    name: 'LinkedIn',
    href: 'https://www.linkedin.com',
    icon: (
      <>
        <rect x="3" y="9" width="4" height="12" rx="1" />
        <circle cx="5" cy="5" r="2" />
        <path d="M11 9h4v2a4 4 0 0 1 7 3v7h-4v-6a2 2 0 0 0-4 0v6h-4Z" />
      </>
    ),
  },
  {
    name: 'YouTube',
    href: 'https://www.youtube.com',
    icon: (
      <>
        <rect x="2" y="5" width="20" height="14" rx="4" />
        <path d="m10 9 5 3-5 3z" fill="currentColor" stroke="none" />
      </>
    ),
  },
]

export default function SocialLinks() {
  return (
    <div className="social-links" aria-label="Redes sociais">
      {socialLinks.map((social) => (
        <a
          href={social.href}
          key={social.name}
          target="_blank"
          rel="noreferrer"
          aria-label={social.name}
          title={social.name}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            {social.icon}
          </svg>
        </a>
      ))}
    </div>
  )
}
