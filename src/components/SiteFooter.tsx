import { Link } from '@tanstack/react-router'
import { nftCategories } from '../domain'
import SocialLinks from './SocialLinks'

export default function SiteFooter() {
  return (
    <footer className="footer">
      <section className="benefits">
        <div>
          <span>✳</span>
          <h3>Segurança da carteira</h3>
          <p>Proteja sua carteira e colecione arte digital verificada com confiança.</p>
        </div>
        <div>
          <span>◉</span>
          <h3>Criadores em destaque</h3>
          <p>Conheça artistas e comunidades que moldam a cultura digital na rede.</p>
        </div>
        <div>
          <span>↗</span>
          <h3>Alertas de lançamentos</h3>
          <p>Receba calendários de cunhagem e novidades selecionadas.</p>
        </div>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            alert('Inscrição recebida!')
          }}
        >
          <h3>Antecipe-se ao próximo lançamento</h3>
          <div>
            <input type="email" required placeholder="Digite seu e-mail" />
            <button>Enviar</button>
          </div>
          <p>Receba lançamentos, histórias de criadores e novidades do mercado.</p>
        </form>
      </section>
      <div className="footer-strip">
        <b>KURIO</b>
        <span>
          Feito para colecionadores,
          <br />
          criadores e cultura
        </span>
        <a href="mailto:contato@kurio.art">contato@kurio.art</a>
        <span>+55 11 4002 8922</span>
      </div>
      <div className="footer-columns">
        <div>
          <h3>Meu perfil</h3>
          <Link to="/profile">Meu perfil</Link>
          <Link to="/profile">Minha coleção</Link>
          <Link to="/profile">Atividade</Link>
        </div>
        <div>
          <h3>Central de ajuda</h3>
          <a href="#journal">Como comprar NFTs</a>
          <a href="#journal">Carteira e segurança</a>
          <a href="#journal">Política do mercado</a>
        </div>
        <div>
          <h3>Coleções</h3>
          {nftCategories.slice(0, 5).map((category) => (
            <a href="#market" key={category}>
              {category}
            </a>
          ))}
        </div>
        <div className="footer-social-column">
          <h3>Redes sociais</h3>
          <SocialLinks />
          <h3>Carteiras compatíveis</h3>
          <small>METAMASK · WALLETCONNECT · COINBASE</small>
        </div>
      </div>
      <div className="copyright">© 2026 Kurio. Propriedade digital para todos.</div>
    </footer>
  )
}
