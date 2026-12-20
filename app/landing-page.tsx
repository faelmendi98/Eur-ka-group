"use client";

import { useEffect, useState } from "react";
import LandingEditor from "./landing-editor";

type PublicPage = "accueil" | "plateforme" | "gestion-projet";

function publicPageFromHash(hash: string): PublicPage {
  if (hash === "#plateforme") return "plateforme";
  if (hash === "#gestion-projet" || hash === "#abonnements") return "gestion-projet";
  return "accueil";
}

export default function LandingPage({ onLogin }: { onLogin: () => void }) {
  const [page, setPage] = useState<PublicPage>("accueil");

  useEffect(() => {
    const updatePage = () => setPage(publicPageFromHash(window.location.hash));
    updatePage();
    window.addEventListener("hashchange", updatePage);
    return () => window.removeEventListener("hashchange", updatePage);
  }, []);

  useEffect(() => {
    if (page === "gestion-projet" && window.location.hash === "#abonnements") {
      document.getElementById("abonnements")?.scrollIntoView();
    } else {
      window.scrollTo(0, 0);
    }
  }, [page]);

  return (
    <LandingEditor page={page}>{(additions, plans) => <div className="landing-page">
      <header className="landing-header">
        <a className="landing-brand" href="#accueil" aria-label="Eurêka Group, accueil">
          <span className="landing-brand-mark" aria-hidden="true">E</span>
          <span>EURÊKA <small>GROUP</small></span>
        </a>
        <nav className="landing-nav" aria-label="Navigation principale">
          <a href="#plateforme">Freelances et mandataires</a>
          <a href="#gestion-projet">Gestion de projet</a>
        </nav>
        <button className="landing-login" onClick={onLogin}>Connexion <span aria-hidden="true">↗</span></button>
      </header>

      <main>
        {page === "accueil" && (
          <>
            <section className="landing-hero" aria-labelledby="landing-title">
              <div className="landing-hero-copy">
                <p className="landing-eyebrow"><span aria-hidden="true" /> Deux services pour faire avancer vos projets</p>
                <div className="landing-title-block">
                  <span>EURÊKA GROUP · ESPACE COLLABORATIF</span>
                  <h1 id="landing-title">Ensemble,<br />donnons vie<br />à vos projets.</h1>
                </div>
                <div className="landing-intro">
                  <p>Choisissez le service qui correspond à vos besoins : trouver des partenaires ou organiser vos projets.</p>
                </div>
              </div>
            </section>
            <section className="landing-features" aria-label="Choisir un service">
              <div className="landing-feature-heading"><span>NOS SERVICES</span><h2>Deux façons<br />d’avancer ensemble.</h2></div>
              <article>
                <span>01 / SANS ABONNEMENT</span>
                <h3>Freelances &amp; mandataires</h3>
                <p>Rencontrez les bons partenaires et collaborez autour de vos missions.</p>
                <a className="landing-card-link" href="#plateforme">Découvrir la plateforme <span aria-hidden="true">↗</span></a>
              </article>
              <article>
                <span>02 / SUR ABONNEMENT</span>
                <h3>Gestion de projet</h3>
                <p>Découvrez un espace dédié à vos projets, à vos équipes et à leurs outils.</p>
                <a className="landing-card-link" href="#gestion-projet">Découvrir la gestion de projet <span aria-hidden="true">↗</span></a>
              </article>
            </section>
          </>
        )}

        {page === "plateforme" && (
          <div className="landing-detail">
            <a className="landing-back" href="#accueil">← Retour aux services</a>
            <p className="landing-kicker">LA PLATEFORME · SANS ABONNEMENT</p>
            <h1>Les bons partenaires<br />pour vos projets.</h1>
            <p className="landing-lead">Eurêka rapproche les mandataires et les freelances pour donner vie à leurs missions et collaborer autour de leurs métiers.</p>
            <button className="landing-primary" onClick={onLogin}>Accéder à la plateforme <span aria-hidden="true">↗</span></button>
            <div className="landing-detail-grid">
              <article><span>01 / MANDATAIRES</span><h2>Exprimez vos besoins</h2><p>Présentez vos demandes et trouvez des professionnels pour vos projets.</p></article>
              <article><span>02 / FREELANCES</span><h2>Valorisez votre métier</h2><p>Retrouvez les missions et les espaces correspondant à votre activité.</p></article>
              <article><span>03 / COLLABORATION</span><h2>Avancez ensemble</h2><p>Suivez vos échanges et vos missions au sein d’un même espace.</p></article>
            </div>
          </div>
        )}

        {page === "gestion-projet" && (
          <div className="landing-detail">
            <a className="landing-back" href="#accueil">← Retour aux services</a>
            <p className="landing-kicker">GESTION DE PROJET · EN PRÉPARATION</p>
            <h1>Vos projets.<br />Vos outils. Un seul espace.</h1>
            <p className="landing-lead">Un espace dédié à la gestion de vos projets et de vos outils, sans les fonctions de gestion de la plateforme freelances et mandataires.</p>
            <a className="landing-primary landing-primary-link" href="#abonnements">Découvrir les abonnements <span aria-hidden="true">↓</span></a>
            <div className="landing-detail-grid">
              <article><span>01 / ORGANISER</span><h2>Projets &amp; tâches</h2><p>Regroupez les étapes et suivez l’avancement de vos projets.</p></article>
              <article><span>02 / COLLABORER</span><h2>Réunions &amp; documents</h2><p>Réunissez les informations utiles à votre équipe.</p></article>
              <article><span>03 / TRAVAILLER</span><h2>Boîte à outils</h2><p>Retrouvez vos notes et vos checklists au même endroit.</p></article>
            </div>
            <section className="landing-pricing" id="abonnements" aria-labelledby="pricing-title">
              <p className="landing-kicker">DES OFFRES ADAPTÉES À VOS BESOINS</p>
              <h2 id="pricing-title">Choisissez votre formule.</h2>
              <p className="landing-pricing-note">Exemples indicatifs, susceptibles de changer. Les abonnements et le paiement ne sont pas encore disponibles.</p>
              <div className="landing-plan-grid">
                <article><h3>Basic</h3><p className="landing-price">À définir</p><p>Les fonctions de base pour organiser vos projets.</p><ul><li>Projets et tâches</li><li>Notes et checklists</li></ul></article>
                <article><h3>Essential</h3><p className="landing-price">CHF <strong>21</strong></p><p>Par utilisateur / mois, facturé annuellement</p><p>Les outils de base et la gestion des réunions pour les équipes.</p></article>
                <article><h3>Premium</h3><p className="landing-price">CHF <strong>28</strong></p><p>Par utilisateur / mois, facturé annuellement</p><p>Une formule destinée aux organisations ayant des besoins avancés de gestion des accès.</p></article>
                {plans}
              </div>
            </section>
          </div>
        )}
        {additions}
      </main>

      <footer className="landing-footer">
        <a href="#accueil">EURÊKA GROUP</a>
        <span>Des idées aux projets, ensemble.</span>
        <button onClick={onLogin}>Se connecter <span aria-hidden="true">↗</span></button>
      </footer>
    </div>}</LandingEditor>
  );
}
