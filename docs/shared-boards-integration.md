# Boards partagés : intégration manuelle

Les routes serveur et l'éditeur sont branchés derrière des indicateurs désactivés
par défaut. Les migrations sont uniquement préparées :
`drizzle/0019_shared_boards.sql` (SQLite/D1) et
`supabase/migrations/0020_shared_boards.sql` (PostgreSQL). Les examiner et les
appliquer séparément avec autorisation, après sauvegarde ; aucune n'est exécutée ici.
La table référence `global_projects(id)` et ne supprime pas les projets en cascade.

## Adaptation serveur

Créer `createSharedBoardsService({db, dialect, authorize})` depuis
`worker/shared-boards.ts`. `db.first(sql, params)` renvoie la première ligne ou
`null`, y compris pour `INSERT/UPDATE ... RETURNING` ; `db.all` renvoie les
lignes. Les paramètres sont toujours liés dans l'ordre des `?`. Pour D1 :
`prepare(sql).bind(...params).first()` et `.all()` (retourner `results`). Pour
PostgreSQL, adapter les `?` en `$1`, `$2`, etc. et utiliser une requête
paramétrée, jamais une interpolation des valeurs. Ces requêtes ne contiennent
pas de `?` littéraux. Utiliser la base primaire, pas une réplique ; chaque
requête doit être exécutée comme une seule instruction atomique. PostgreSQL doit
utiliser le niveau READ COMMITTED, ou gérer les erreurs de sérialisation. La
migration PostgreSQL active RLS sans politique et révoque les accès directs
`anon`/`authenticated` : utiliser un rôle serveur autorisé à contourner RLS.

Fournir au service l'identifiant utilisateur issu de l'authentification serveur,
jamais celui de la requête client. `authorize(userId, projectId, access)` doit
vérifier à chaque opération l'accès au projet et le droit de lecture/écriture.
Les routes intégrées appliquent l'authentification et les contrôles d'origine ;
le service autonome ne les applique pas lui-même. Ne jamais journaliser ni
exposer les jetons de verrou à d'autres utilisateurs. Un retrait
de permission concurrent peut survenir entre `authorize` et l'instruction SQL ;
si une révocation immédiatement atomique est requise, intégrer l'autorisation
dans la même transaction avec verrouillage approprié ou dans chaque instruction.

Exposer les méthodes suivantes avec `userId` et `projectId` contrôlés :

* `list(userId, projectId)` : lecture des documents et révisions.
* `importLocalBoard(userId, projectId, document, {browserId, importKey})` :
  copie indépendante ; `sourceBoardId` conserve l'ID d'origine, `document.id`
  devient l'ID serveur. Identifiants clients stables, non vides, 200 caractères
  maximum. Unicité par projet de `importKey` et de `(browserId, sourceBoardId)`.
* `acquire(userId, projectId, boardId)` : `{token, expiresAt}` ; échéance en
  secondes Unix, bail de 120 secondes selon l'horloge de la base.
* `renew(userId, projectId, boardId, token)` : renouveler avant expiration.
* `save(userId, projectId, boardId, token, revision, document)` : écriture
  conditionnelle atomique ; utiliser ensuite la révision retournée.
* `release(userId, projectId, boardId, token)` : libération conditionnelle.
* `delete(userId, projectId, boardId, token, revision)` : suppression logique
  conditionnée au verrou non expiré et à la révision.

Mapper `SharedBoardsError` `invalid`/`forbidden`/`conflict` en 400/403/409 ;
`conflict` inclut board absent, verrou occupé/expiré, révision périmée,
réutilisation incorrecte d'identifiants d'import et import précédemment supprimé.
Les erreurs techniques doivent rester des erreurs serveur. En cas de conflit,
conserver le brouillon client, relire et demander une résolution explicite.
Après perte d'une réponse d'acquisition, le bail expirera automatiquement.

## Import et limites

Le choix est l'import automatique, sans suppression ni remplacement de la clé
`eureka-project-boards:${projectId}`. Au montage du projet, appeler
`importLocalBoardsAutomatically(projectId, deps)` depuis
`worker/shared-boards-client.ts`. Fournir `storage: window.localStorage`, un
`send(projectId, document, identity)` qui appelle la route d'import, et
`withProjectLock: (id, work) => navigator.locks.request('eureka-board-import:' + id, work)`.
Ce verrou navigateur doit être partagé entre tous les onglets ; si Web Locks
est indisponible, ne pas lancer automatiquement sans mécanisme équivalent.
L'auxiliaire conserve un identifiant navigateur par projet, une clé d'import et
le snapshot original par board dans des clés locales distinctes, **avant**
l'envoi. Ne pas effacer ces métadonnées : une perte de celles-ci ou des données
du navigateur empêche de garantir l'idempotence. Une erreur de stockage arrête
l'import sans toucher aux boards locaux. Des IDs source dupliqués sont refusés.

Une réponse perdue se réessaie avec les mêmes identifiants et le même snapshot ;
le serveur renvoie le board courant, même s'il a été modifié entre-temps. Un
même ID source provenant d'un autre navigateur reste une copie distincte. Un
contenu différent réutilisant les mêmes identifiants retourne `conflict`, sans
écraser le serveur ; `localChanged: true` signale aussi qu'un board local a
changé depuis le snapshot. Préserver ce contenu et demander une résolution
explicite, notamment par création d'un nouvel ID source si une copie distincte
est souhaitée. La comparaison locale peut signaler un changement si seul l'ordre
des propriétés JSON change. L'import multi-board n'est pas transactionnel ;
après erreur, rappeler l'auxiliaire. La place nécessaire au stockage des
snapshots peut dépasser le quota navigateur, notamment pour les images.

La suppression est logique : contenu, snapshot et clé sont conservés en base,
mais le board disparaît de `list` et ne peut plus être modifié ni réimporté
avec les mêmes identifiants. Cela empêche sa résurrection après réponse perdue ;
ce n'est pas un effacement physique ou une politique de rétention.
Ne pas remplacer automatiquement les boards locaux par la liste serveur.

## Routes serveur

Les routes sont désactivées par défaut. Après application manuelle de la
migration et validation sur une base isolée, `SHARED_BOARDS_ENABLED=true`
les active ; `NEXT_PUBLIC_SHARED_BOARDS_ENABLED=true` active l'éditeur partagé
à la compilation du client :

| Méthode et chemin sous `/api/v1/global-projects/:projectId/boards` | Corps JSON | Résultat |
| --- | --- | --- |
| `GET /` | — | `{boards: SharedBoard[]}` |
| `POST /import` | `{document, browserId, importKey}` | `{board: SharedBoard}` |
| `POST /:boardId/lock` | — | `{token, expiresAt}` |
| `POST /:boardId/lock/renew` | `{token}` | `{expiresAt}` |
| `POST /:boardId/lock/release` | `{token}` | `{ok: true}` |
| `PUT /:boardId` | `{token, revision, document}` | `{board: SharedBoard}` |
| `DELETE /:boardId` | `{token, revision}` | `{ok: true}` |

L'éditeur renouvelle le verrou et conserve séparément les modifications non
confirmées. Sur perte de verrou, il passe en lecture seule. Un brouillon fondé
sur une ancienne version est conservé sans écraser la version serveur et exige
une résolution manuelle. L'application locale en lecture seule ne peut pas
effectuer d'écritures sur la base de production.

Le format est conservé comme JSON, sauf l'ID principal ; taille maximale 5 Mio
UTF-8 par document (images incluses). Les champs `id`, `name`, `summary` et
`pages` sont vérifiés, pas le détail des pages/blocs ni les URL : valider et
assainir selon le rendu avant utilisation. Pas d'historique des sauvegardes,
fusion automatique, notifications, ni nettoyage des verrous
expirés nécessaire. Les jetons restent en base et doivent être protégés comme
des secrets ; ne pas exposer directement la table par une API publique/RLS.
Les migrations PostgreSQL et l'adaptateur de production nécessitent des tests
sur environnement isolé avant déploiement.
