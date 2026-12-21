# Eurêka Group — V1 privée

Première version serveur du MVP Documents, construite dans le projet existant sans refonte de l’interface.

## Architecture

- Interface : React 19, TypeScript, Next.js/Vinext et CSS existants.
- Identité et sessions : connexion ChatGPT gérée par l’hébergement.
- Données persistantes : Cloudflare D1, migration dans `drizzle/0000_eureka_v1.sql`.
- Documents privés : Cloudflare R2, téléchargements contrôlés par le serveur.
- API et autorisations : `worker/v1-api.ts`.
- Tests de sécurité et de workflow : `tests/`.

Les comptes, métiers, demandes, devis, missions, candidatures, projets, jalons, documents, notifications, factures et journaux ne sont plus stockés dans le navigateur. `localStorage` reste réservé à des préférences visuelles non sensibles.

## Connexion et rôles

La version publiée utilise « Se connecter avec ChatGPT ». Eurêka ne reçoit ni ne conserve le mot de passe. Les rôles disponibles sont : Freelance, Mandataire, Spécialiste métier, Admin Métier et Admin Eurêka.

Un utilisateur public ne peut pas s’attribuer un rôle administrateur. Les invitations administratives sont liées à une adresse e-mail précise.

## Développement et vérification

Prérequis : Node.js 22.13 ou plus récent.

```bash
npm install
npm test
npm run lint
npm run build
```

Pour créer les trois comptes Admin Eurêka dans une base D1 locale, lance d’abord l’application avec `npm run dev`, puis exécute `npm run setup:local-admins`. Les mots de passe sont générés localement et affichés une seule fois pour les comptes sans identifiants ; les mots de passe existants ne sont pas modifiés. Chaque collaborateur doit exécuter cette commande sur sa propre base locale. Cela ne crée pas de comptes en production et aucun mot de passe n’est partagé par Git.

La migration est reproductible et crée les contraintes, index et déclencheurs empêchant les relations entre métiers différents.

Le démarrage local par défaut (`npm run dev`) lance Netlify Dev et le runtime Netlify/Supabase; `npm run dev:supabase` reste disponible comme alias. La version locale s’ouvre par défaut en mode normal. Depuis une session Admin Eurêka sur `localhost`, « Ouvrir le mode édition » affiche les outils de prévisualisation des interfaces Admin métier, Mandataire et Freelance sans créer de comptes. Le passage entre les deux modes reste sur la même page et conserve la session ; l’aperçu ne change pas l’identité authentifiée ni les permissions serveur. Le runtime local bloque toutes les écritures métier afin de protéger les données de production ; seules la connexion et la déconnexion sont autorisées. Les modifications de code locales ne sont publiées qu’après fusion d’une PR et déploiement.

L’adresse principale affiche la page d’accueil publique, avec deux parcours : la plateforme freelances-mandataires sans abonnement et la présentation de l’offre de gestion de projet en préparation. Les tarifs et fonctionnalités des formules affichées sont indicatifs ; la souscription, le paiement et l’espace dédié ne sont pas encore activés. « Connexion » ouvre le formulaire existant ou l’espace de travail si une session est déjà active ; les liens de confirmation et de récupération restent accessibles directement.

Sur `localhost`, « Modifier les pages du site » ouvre l’éditeur des pages publiques : choisir une page, cliquer sur un élément puis modifier son texte, ses couleurs, ses dimensions ou sa position. Les dimensions peuvent aussi être ajustées en étirant le coin inférieur droit de l’élément sélectionné. Le bouton « Bloc parent » permet de sélectionner un conteneur ; « Masquer » le retire du site publié sans le supprimer définitivement. On peut ajouter un texte, un bouton avec un lien ou une formule d’abonnement, puis les sélectionner pour les personnaliser. Les dimensions sont limitées à la largeur du conteneur afin de préserver l’affichage mobile. Les positions sont des décalages visuels : vérifier les différents formats avant publication.

Le brouillon est conservé dans le navigateur local mais ne suffit pas pour publier. Cliquer sur « Enregistrer dans le projet » écrit directement `app/landing-design.json` ; inclure ensuite ce fichier dans le commit et pousser le code. L’enregistrement est réservé au serveur Netlify local et n’est pas disponible en production. L’éditeur ne modifie ni les données Supabase ni la facturation. Une modification ultérieure de la structure du code des pages peut nécessiter de revoir les personnalisations associées.

Sur l’écran de connexion et dans les espaces connectés, le bouton local « Modifier les pages du site » permet de sélectionner un élément et de modifier ses textes fixes pris en charge ainsi que son style. « Naviguer dans le site » permet de changer d’écran, puis « Sélectionner un élément » reprend la sélection. Certains textes calculés ou issus de données ne sont pas modifiables ici : l’éditeur ne modifie ni les données métier ni les fonctions. Le style s’applique à tous les éléments correspondant au même type. « Enregistrer dans le projet » écrit les modifications dans `app/gui-copy.json` pour les textes et `app/gui-design.json` pour le style ; inclure les fichiers modifiés dans le commit. Les personnalisations étant liées à la structure de l’interface, vérifier leurs effets après toute modification du code et sur mobile.

L’accueil affiche les notifications personnelles persistantes, actualisées toutes les 30 secondes. Les rappels de séance sont créés à la planification et deviennent visibles une heure avant le début. La lecture ne peut pas être enregistrée dans le mode local en lecture seule. La migration `0014_notification_reminders.sql`, à appliquer après les migrations précédentes, ajoute les rappels pour les séances déjà planifiées.

Les accueils Admin métier, Freelance et Mandataire reprennent les accès rapides de l’accueil Admin Eurêka avec les sections propres à chaque rôle. Les raccourcis retirés réapparaissent au rechargement de la page.

« Mes tâches » regroupe les tâches attribuées à l’utilisateur par projet puis par volet. Dans un volet, les filtres par statut et le détail des tâches restent disponibles.

« Ma boîte à outils » présente le bloc-notes personnel, les checklists personnelles et les blocs-notes/checklists partagés des projets accessibles. Dans « Mes blocs-notes → Mon bloc note », les notes personnelles et les notes de projet créées par l’utilisateur restent accessibles sans déplacement des données. Les outils de projet restent liés au projet et sont actualisés automatiquement ; les anciennes checklists stockées uniquement dans le navigateur restent locales et ne sont pas partagées. En local, les outils enregistrés en base restent consultables mais non modifiables tant que la protection en lecture seule est activée.

Dans les fiches Freelances et Mandataires, l’Admin métier peut suspendre, réactiver ou retirer une adhésion, après confirmation. La suspension peut durer de 1 à 3650 jours ou être indéterminée. Une suspension expirée est réactivée au prochain appel API authentifié de la personne concernée ; le mode local en lecture seule ne modifie pas la base. Ces actions ne suppriment ni le compte, ni les autres adhésions, ni les accès aux projets transversaux. Appliquer la migration Supabase `0017_trade_membership_suspension.sql` (ou D1 `0016_trade_membership_suspension.sql`) avant de déployer le code.

Pour activer les checklists sur le site en ligne, appliquer dans l’ordre les migrations Supabase `0013_project_number_toolbox.sql`, `0014_notification_reminders.sql` et `0015_project_checklist_uses.sql` avant de déployer le code correspondant. La création, la modification et l’utilisation des checklists sont alors enregistrées en base ; le mode édition local reste une démonstration isolée.

Les checklists de projet sont des modèles communs : chaque utilisation crée un brouillon personnel dont les cases sont initialement décochées. Le nom est obligatoire pour l'enregistrer ou la terminer ; les utilisations terminées figurent dans l'historique partagé, même si certaines cases restent vides. Annuler supprime définitivement le brouillon. Une ancienne checklist locale peut être copiée explicitement dans un projet réel. La migration `0015_project_checklist_uses.sql` doit être appliquée après les précédentes avant d'utiliser cette fonctionnalité.

Les boards et leurs dessins au crayon sont enregistrés dans le navigateur local ; ils ne sont pas partagés entre utilisateurs ou appareils.

## Déploiement de production

La fusion d’une PR vers `main` déclenche `.github/workflows/deploy-netlify.yml`, qui construit l’application et publie le site sur Netlify. Une approbation sans fusion ne déclenche pas de déploiement. Avant de fusionner la PR qui ajoute ce workflow, configure dans les secrets Actions du dépôt `NETLIFY_AUTH_TOKEN` (jeton personnel Netlify) et `NETLIFY_SITE_ID` (API ID du site Netlify). Le jeton se crée dans les paramètres utilisateur Netlify, et l’API ID se trouve dans les paramètres du site. Ne jamais inscrire ces valeurs dans le code ou les envoyer dans une PR.

## Limites avant ouverture commerciale

- Les textes juridiques sont des projets à faire valider.
- L’adresse d’Isiane Mendi doit être fournie avant l’activation de son compte Admin Eurêka.
- Le paiement automatique et le reversement aux freelances sont volontairement absents. La V1 utilise un suivi manuel des virements.
- Aucun antivirus externe n’est intégré : les formats et tailles sont strictement limités, les fichiers sont privés et stockés sans exécution.
- Les e-mails transactionnels externes ne sont pas activés ; les notifications internes sont persistantes.
- Un audit de sécurité indépendant reste nécessaire avant de déposer de vrais plans industriels confidentiels.

La version complète originale reste séparée de ce projet V1.

## POC Supabase / Netlify

La cible envisagée pour le POC est Netlify pour l’application et Supabase pour PostgreSQL, Auth et Storage. Le dépôt contient la première migration PostgreSQL, générée à partir des migrations D1 :

```bash
npm run db:supabase:generate
```

Elle crée les tables applicatives, les contraintes d’isolation, active RLS sans donner d’accès direct aux rôles `anon` et `authenticated`, et crée le bucket privé `eureka-documents`. Les anciennes tables de mots de passe et de sessions ne sont pas migrées : le script de copie crée des comptes Supabase Auth avec des mots de passe aléatoires non conservés ; les utilisateurs devront réinitialiser leur mot de passe.

Le transfert initial de données D1 vers PostgreSQL se lance après avoir copié `.env.example` en `.env.local` et renseigné les accès Supabase localement :

```bash
npm run db:supabase:migrate
npm run db:supabase:migrate -- --apply
```

La première commande effectue un pré-contrôle ; `--apply` importe les lignes et crée les comptes Auth. Le script lit D1 à distance avec Wrangler, n’écrit jamais dans Cloudflare et efface son export temporaire. Il refuse de continuer si la table `documents` contient des références de fichiers, car le compte Cloudflare actuel ne permet pas de vérifier/copier les objets R2. Le contrôle effectué pour ce POC a trouvé une base D1 de 569 Ko, un utilisateur, un métier et aucune ligne de document.

Le runtime Netlify est configuré dans `netlify.toml` et `netlify/functions/v1.mjs`. `npm run build:netlify` produit l’export statique Next.js ; la fonction serveur gère l’authentification Supabase (connexion, confirmation d’adresse, session, déconnexion et récupération du mot de passe), puis délègue les routes métier à `worker/v1-api.ts` via un adaptateur PostgreSQL/Storage. Les demandes d’adhésion freelance/mandataire créent le compte Supabase Auth, le profil, la demande et le document privé dans `eureka-documents`. Les clés Supabase restent côté serveur. Les mots de passe des comptes importés étant aléatoires, chaque utilisateur doit passer par « Mot de passe oublié » pour en définir un.

Avant un déploiement Netlify, renseigner dans les variables d’environnement **serveur** du site `SUPABASE_URL`, `SUPABASE_DB_URL` et `SUPABASE_SERVICE_ROLE_KEY` (ou la clé secrète Supabase utilisée comme clé de service). Ne pas les préfixer par `NEXT_PUBLIC_`. Ajouter également l’URL publique Netlify dans la configuration Auth de Supabase (**Site URL** et URL de redirection autorisée) pour les retours vers `/?auth=recovery` et `/?auth=verify`.

Le portage des routes métier réutilise les contrôles d’autorisation existants et une couche de compatibilité D1/PostgreSQL ; cette traduction SQL doit être validée sur les workflows réels avant usage commercial. L’activation d’une invitation administrateur n’est pas encore migrée. Le contenu R2 n’a pas été transféré ni inventorié indépendamment des lignes `documents`. Les tests ciblés du runtime passent et le build statique Netlify est vérifié, mais aucun déploiement Netlify ni test complet contre les services Supabase distants n’a été effectué. Valider les parcours métier et Storage sur le projet Supabase, puis déployer le POC. Les offres gratuites conviennent aux essais, pas à une mise en production commerciale.

Pour créer des comptes Admin métier depuis l’espace Admin Eurêka, appliquer également la migration Supabase `0016_admin_postal_address.sql` avant le déploiement. L’administrateur transmet le mot de passe temporaire par un canal sécurisé et attribue ensuite un métier depuis la liste des utilisateurs. Le compte apparaît sans rôle ni métier dans les utilisateurs actifs ; il n’a pas accès à un espace métier avant son attribution. L’adresse `@eureka-group.ch` sert d’identifiant : la création du compte ne crée pas de boîte e-mail.
