# Eurêka Group — V1 privée

Première version serveur du MVP Documents, construite dans le projet existant sans refonte de l’interface.

## Architecture

- Interface : React 19, TypeScript, Next.js et CSS existants.
- Hébergement : Netlify.
- Identité et sessions : Supabase Auth.
- Données persistantes : PostgreSQL Supabase, migrations dans `supabase/migrations/`.
- Documents privés : Supabase Storage, téléchargements contrôlés par le serveur.
- API et autorisations : `netlify/functions/v1.mjs` et `worker/v1-api.ts`.
- Tests de sécurité et de workflow : `tests/`.

Les comptes, métiers, demandes, devis, missions, candidatures, projets, jalons, documents, notifications, factures et journaux ne sont plus stockés dans le navigateur. `localStorage` reste réservé à des préférences visuelles non sensibles.

## Connexion et rôles

La version publiée utilise Supabase Auth avec identifiant e-mail et mot de passe. Eurêka conserve les données de compte minimales nécessaires dans Supabase. Les rôles disponibles sont : Freelance, Mandataire, Spécialiste métier, Admin Métier et Admin Eurêka.

Un utilisateur public ne peut pas s’attribuer un rôle administrateur. Les invitations administratives sont liées à une adresse e-mail précise.

## Développement et vérification

Prérequis : Node.js 22.13 ou plus récent.

```bash
npm install
npm test
npm run lint
npm run build
```

Le démarrage local par défaut (`npm run dev`) lance Netlify Dev et le runtime Netlify/Supabase; `npm run dev:supabase` reste disponible comme alias. La version locale fonctionne en mode écriture et utilise la même base Supabase que l’environnement configuré. Les créations de comptes, projets, membres et modifications métier sont donc persistantes et peuvent apparaître après déploiement du code. Les données locales ne sont pas isolées : utiliser un compte de test ou une base de test dédiée avant toute manipulation sensible. Les modifications de code locales ne sont publiées qu’après fusion d’une PR et déploiement.

L’adresse principale affiche la page d’accueil publique, avec deux parcours : la plateforme freelances-mandataires sans abonnement et la présentation de l’offre de gestion de projet en préparation. Les tarifs et fonctionnalités des formules affichées sont indicatifs ; la souscription, le paiement et l’espace dédié ne sont pas encore activés. « Connexion » ouvre le formulaire existant ou l’espace de travail si une session est déjà active ; les liens de confirmation et de récupération restent accessibles directement.

Sur `localhost`, « Modifier les pages du site » ouvre l’éditeur des pages publiques : choisir une page, cliquer sur un élément puis modifier son texte, ses couleurs, ses dimensions ou sa position. Les dimensions peuvent aussi être ajustées en étirant le coin inférieur droit de l’élément sélectionné. Le bouton « Bloc parent » permet de sélectionner un conteneur ; « Masquer » le retire du site publié sans le supprimer définitivement. On peut ajouter un texte, un bouton avec un lien ou une formule d’abonnement, puis les sélectionner pour les personnaliser. Les dimensions sont limitées à la largeur du conteneur afin de préserver l’affichage mobile. Les positions sont des décalages visuels : vérifier les différents formats avant publication.

Le brouillon est conservé dans le navigateur local mais ne suffit pas pour publier. Cliquer sur « Enregistrer dans le projet » écrit directement `app/landing-design.json` ; inclure ensuite ce fichier dans le commit et pousser le code. L’enregistrement est réservé au serveur Netlify local et n’est pas disponible en production. L’éditeur ne modifie ni les données Supabase ni la facturation. Une modification ultérieure de la structure du code des pages peut nécessiter de revoir les personnalisations associées.

Sur l’écran de connexion et dans les espaces connectés, le bouton local « Modifier les pages du site » permet de sélectionner un élément et de modifier ses textes fixes pris en charge ainsi que son style. « Naviguer dans le site » permet de changer d’écran, puis « Sélectionner un élément » reprend la sélection. Certains textes calculés ou issus de données ne sont pas modifiables ici : l’éditeur ne modifie ni les données métier ni les fonctions. Le style s’applique à tous les éléments correspondant au même type. « Enregistrer dans le projet » écrit les modifications dans `app/gui-copy.json` pour les textes et `app/gui-design.json` pour le style ; inclure les fichiers modifiés dans le commit. Les personnalisations étant liées à la structure de l’interface, vérifier leurs effets après toute modification du code et sur mobile.

L’accueil affiche les notifications personnelles persistantes, actualisées toutes les 30 secondes. Les rappels de séance sont créés à la planification et deviennent visibles une heure avant le début. La lecture ne peut pas être enregistrée dans le mode local en lecture seule. La migration `0014_notification_reminders.sql`, à appliquer après les migrations précédentes, ajoute les rappels pour les séances déjà planifiées.

Le calendrier permet de créer des événements personnels privés, avec heure et description facultatives. La répétition peut être quotidienne (tous les 1 à 6 jours), hebdomadaire, toutes les deux semaines ou mensuelle, avec une date de fin facultative. Pour un jour absent d'un mois, la répétition mensuelle utilise son dernier jour. L'heure indiquée reste une heure civile, sans conversion de fuseau. Avant déploiement, appliquer manuellement les migrations précédentes puis `supabase/migrations/0024_personal_calendar.sql` (ou `drizzle/0024_personal_calendar.sql` pour SQLite). Le mode local protégé en lecture seule refuse les créations.

Les accueils Admin métier, Freelance et Mandataire reprennent les accès rapides de l’accueil Admin Eurêka avec les sections propres à chaque rôle. Les raccourcis retirés réapparaissent au rechargement de la page.

« Mes tâches » regroupe les tâches attribuées à l’utilisateur par projet puis par volet. Dans un volet, les filtres par statut et le détail des tâches restent disponibles.

« Ma boîte à outils » présente le bloc-notes personnel, les checklists personnelles et les blocs-notes/checklists partagés des projets accessibles. Dans « Mes blocs-notes → Mon bloc note », les notes personnelles et les notes de projet créées par l’utilisateur restent accessibles sans déplacement des données. Les outils de projet restent liés au projet et sont actualisés automatiquement ; les anciennes checklists stockées uniquement dans le navigateur restent locales et ne sont pas partagées. En local, les outils enregistrés en base restent consultables mais non modifiables tant que la protection en lecture seule est activée.

Dans les fiches Freelances et Mandataires, l’Admin métier peut suspendre, réactiver ou retirer une adhésion, après confirmation. La suspension peut durer de 1 à 3650 jours ou être indéterminée. Une suspension expirée est réactivée au prochain appel API authentifié de la personne concernée ; le mode local en lecture seule ne modifie pas la base. Ces actions ne suppriment ni le compte, ni les autres adhésions, ni les accès aux projets transversaux. Appliquer la migration Supabase `0017_trade_membership_suspension.sql` (ou D1 `0016_trade_membership_suspension.sql`) avant de déployer le code.

L’Admin Eurêka règle la commission de chaque métier dans sa fiche et la commission Eurêka dans Finance. Les taux sont enregistrés avec deux décimales au maximum ; leur somme ne peut pas dépasser 100 %. Ces réglages ne sont pas encore reliés aux devis ou paiements et aucun graphique de transactions n’est disponible. Appliquer la migration Supabase `0018_finance_commission_settings.sql` (ou SQLite `0017_finance_commission_settings.sql`) avant d’utiliser ces champs.

Un nouveau devis accepté attend la confirmation d'un paiement simulé avant la publication de la mission. Le mandataire peut reprendre une confirmation en attente ; le paiement simulé est toujours validé. Aucun argent n'est prélevé, bloqué ou versé, et aucune coordonnée bancaire ne doit être saisie. Les anciens devis acceptés ne sont pas modifiés. Appliquer la migration Supabase `0019_simulated_quote_payments.sql` (ou SQLite `0018_simulated_quote_payments.sql`) avant de déployer ce parcours.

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

## Production Netlify / Supabase

Le runtime est configuré dans `netlify.toml` et `netlify/functions/v1.mjs`. Supabase fournit PostgreSQL, Auth et Storage. Les migrations SQL versionnées se trouvent dans `supabase/migrations/` et constituent la seule source de schéma de production.

La fonction Netlify gère la connexion Supabase, puis délègue les routes métier à `worker/v1-api.ts` via un adaptateur PostgreSQL/Storage. Les fichiers privés sont stockés dans le bucket Supabase `eureka-documents`.

L’action « Consulter » affiche les PDF et les fichiers Word DOCX dans la plateforme pour les utilisateurs autorisés. L’aperçu DOCX est généré dans le navigateur et sa mise en page peut différer de Word ; les anciens fichiers DOC, Excel et CAO ne disposent pas encore d’aperçu. Les transferts passent actuellement par les réponses et requêtes Netlify tamponnées : leur limite de 6 Mo, réduite par l’encodage des fichiers binaires, peut empêcher le transfert de fichiers plus volumineux.

Avant un déploiement Netlify, renseigner côté serveur `SUPABASE_URL`, `SUPABASE_DB_URL` et `SUPABASE_SERVICE_ROLE_KEY`. Ne pas les préfixer par `NEXT_PUBLIC_`. Ajouter l’URL Netlify dans la configuration Auth Supabase (**Site URL** et redirections autorisées) pour les flux de vérification et de récupération.

L’activation d’une invitation administrateur reste à finaliser. Les migrations Supabase doivent être appliquées dans l’ordre avant déploiement.
