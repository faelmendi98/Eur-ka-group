# Cloche, épingles et événements

Les préférences et la consultation des notifications sont branchées dans
`worker/v1-api.ts`, pour les projets, tâches, volets et boards partagés. Les
autres types sont refusés. L'accès est calculé avec
`globalProjectContributor` pour un compte toujours actif et un rôle actuel.

## Activation côté serveur

La fonctionnalité est **désactivée par défaut**. Seule la chaîne exacte
`ITEM_ENGAGEMENT_ENABLED=true` l'active ; une variable absente ou toute autre
valeur la désactive. Sur Netlify, `supabase-runtime.mjs` transmet la variable
d'environnement serveur au worker. Pour un autre runtime, définir la même
propriété dans `V1Env` côté serveur.

Lorsqu'elle est désactivée, `/api/v1/item-engagement` renvoie 404 et
`/api/v1/notifications` conserve son comportement antérieur, sans requête aux
tables `item_engagement_*` ; la migration n'est alors pas nécessaire. Pour
activer, appliquer d'abord la migration appropriée après validation, puis définir
le flag sur `true` et redéployer/redémarrer selon le runtime. Désactiver le flag
masque les nouvelles préférences et notifications sans supprimer les données.

La migration préparée `0022_task_project_activity.sql` produit des événements
transactionnels pour les abonnements aux projets, tâches, volets et boards
partagés lors des changements de tâches et de volets, des ajouts de commentaires
et documents aux tâches et des changements de contenu des boards. Les autres
éléments ne sont pas couverts.
Ces événements sont conservés même sans abonné : prévoir leur rétention.
La couverture reste partielle : ces cas ont été testés sur SQLite, mais pas sur
PostgreSQL ni sur une base réelle. La migration préparée `0023_task_deadline_reminders.sql`
ajoute les rappels des échéances de tâches aux abonnements projet, tâche ou
volet : ils sont calculés à la lecture, la veille à 9 h à Zurich. Les autres
échéances ne sont pas couvertes.

Appliquer manuellement, après revue et sauvegarde, **soit**
`drizzle/0021_item_engagement.sql` pour SQLite **soit**
`supabase/migrations/0021_item_engagement.sql` pour PostgreSQL, puis les migrations
`0022_task_project_activity.sql` et `0023_task_deadline_reminders.sql` du même
répertoire. La migration des boards (`drizzle/0019_shared_boards.sql` ou
`supabase/migrations/0020_shared_boards.sql`) doit être appliquée avant `0022`.
Vérifier la numérotation avant application. Aucune migration n'a été exécutée sur une base
réelle. PostgreSQL active RLS sans politique : accès uniquement via un rôle
serveur autorisé à contourner RLS ; ne pas exposer ces tables directement.
Les épingles restent désactivées tant que les deux variables
`ITEM_ENGAGEMENT_ENABLED=true` et `NEXT_PUBLIC_ITEM_ENGAGEMENT_ENABLED=true`
ne sont pas configurées respectivement côté serveur et à la compilation du
client. Les cloches des projets, tâches, volets et boards partagés suivent
uniquement les activités ci-dessus ; les rappels d'échéance concernent les
abonnements projet, tâche et volet. Les autres cloches restent désactivées.
Les boards nécessitent aussi `SHARED_BOARDS_ENABLED=true` côté serveur et
`NEXT_PUBLIC_SHARED_BOARDS_ENABLED=true` à la compilation du client.
Activer le flag uniquement après application de la migration : lorsqu'il est
activé, `GET /api/v1/notifications` nécessite ces tables et ne doit pas ignorer
silencieusement les erreurs de stockage.

`GET /api/v1/notifications` fusionne les notifications existantes et les
notifications d'abonnement disponibles, avec `kind: "item_engagement"` et un ID
réservé `item-engagement:` suivi de l'ID d'événement encodé. Le `PATCH` existant
accepte cet ID, contrôle le destinataire, la disponibilité et l'accès courant,
et masque une notification après révocation. `/session` conserve son ancien
comportement et ne fusionne pas ces notifications.

## Dépendances de l'interface autonome

Pour une intégration différente, importer `createItemEngagement` et `handleItemEngagementRequest` depuis
`worker/item-engagement.ts`. Injecter :

* `db.all(sql, values)` → promesse d'un tableau de lignes ; `db.run(sql, values)`
  → promesse résolue après écriture. Les paramètres `?` sont **toujours liés**,
  jamais interpolés. Les timestamps sont des chaînes UTC ISO à millisecondes.
* `canAccess(userId, {projectId, kind, id}, action)` → promesse booléenne
  autoritaire, `false` si absent ou interdit. `read` signifie lire le contenu,
  `write` modifier ses préférences, `publish` publier/annuler un événement.
  Valider l'existence, le projet parent, le type et les droits propres à chaque
  sous-élément, même pour les notifications. Ne pas traiter une erreur comme
  une autorisation ; elle interrompt la requête.
* `getLabel(userId, item)` → promesse du libellé courant autorisé, pour
  l'adaptateur HTTP. Le label fourni par le client est ignoré et non stocké.
* Facultatif : `now()` renvoyant une `Date` serveur fiable (tests/horloge).

Adaptation D1 indicative :

```ts
const db = {
  async all<T>(sql: string, values: (string | number | null)[]): Promise<T[]> {
    return (await D1.prepare(sql).bind(...values).all<T>()).results;
  },
  async run(sql: string, values: (string | number | null)[]) {
    await D1.prepare(sql).bind(...values).run();
  },
};
```

Avec `postgres` côté serveur, convertir les `?` en `$1`, `$2`, etc. puis utiliser
`sql.unsafe(requeteConvertie, values)` pour les deux méthodes, et renvoyer les
lignes pour `all`. Cette conversion est valable pour les requêtes fixes actuelles
du module, qui ne contiennent pas de `?` littéraux ; elle ne doit pas servir de
convertisseur SQL général. Exemple :

```ts
const placeholders = (query: string) => {
  let i = 0;
  return query.replace(/\?/g, () => `$${++i}`);
};
const db = {
  async all<T>(query: string, values: (string | number | null)[]): Promise<T[]> {
    return Array.from(await sql.unsafe(placeholders(query), values)) as T[];
  },
  async run(query: string, values: (string | number | null)[]) {
    await sql.unsafe(placeholders(query), values);
  },
};
```

## HTTP

L'API v1 existante effectue déjà ce branchement. Dans un autre routeur,
authentifier d'abord la requête et appeler
`handleItemEngagementRequest(request, authenticatedUserId, {db, canAccess, getLabel})`
pour `/api/v1/item-engagement`. L'identifiant doit provenir exclusivement de
la session serveur. Appliquer aussi les protections habituelles CSRF/origine,
limites de taille et débit. L'adaptateur ne vérifie ni URL ni session.

* `GET` → `{items:[{projectId,kind,itemId,label,subscribed,pinned}]}` :
  préférences actives uniquement, et filtrées selon les droits actuels.
* `PUT` JSON `{projectId,kind,itemId,label,subscribed,pinned}` → `{item:...}`
  de même forme. Les deux booléens sont obligatoires et remplacent les deux
  valeurs ; `label` est facultatif et ignoré. Une préférence désactivée sur
  les deux champs n'apparaît plus dans GET. Le libellé retourné vient du serveur.
* Sur l'API v1 : `kind: "project"` avec `itemId: projectId`, ou `kind: "task"`
  et `kind: "subject"` avec l'identifiant de la tâche ou du volet du projet.
  `kind: "board"` est disponible si les boards partagés sont activés.
  La clé inclut toujours les trois champs.
* Erreurs : 400 données invalides, 404 inexistant/interdit, 405 méthode,
  500 erreur interne. Réponses `Cache-Control: no-store`.

## Service d'événements

`const service = createItemEngagement({db, canAccess, now})`. Les méthodes
prennent l'utilisateur authentifié en premier argument :

* `getPreferences(userId, item)`, `setPreferences(userId, item,
  {subscribed, pinned})`, `listPreferences(userId)`.
* `createEvent(actorId, {eventId, item, type, message, availableAt?})` :
  `eventId` globalement unique et stable pour l'action métier ; `item` utilise
  `{projectId, kind, id}`. `availableAt` optionnel est une `Date`. Retour `void`.
  Le service vérifie `publish`, enregistre l'événement et crée au plus une
  notification par abonné ayant `read`. Répéter avec le même ID et les mêmes
  données répare une distribution partielle sans doublon ; conflit si ID
  réutilisé avec d'autres données ou si l'événement a été annulé.
* `createDeadlineReminder(actorId, {eventId, item, type, message, dueDate})` :
  `dueDate` est une date civile zurichoise stricte `YYYY-MM-DD`. Disponibilité
  calculée à 09:00 Zurich la veille, avec les règles
  de fuseau de l'environnement (`Intl`, tzdata requises). Un rappel créé en
  retard devient immédiatement visible.
* `cancelEvent(actorId, eventId)` masque durablement l'événement et toutes ses
  notifications après contrôle `publish`. Il ne supprime aucune ligne. Pour une
  échéance déplacée/supprimée, appeler explicitement cette méthode puis, si
  nécessaire, créer un nouveau rappel avec un nouvel ID.
* `listNotifications(userId)` → événements disponibles, non annulés et
  actuellement accessibles : `{eventId,item,type,message,availableAt,readAt}`.
  `markNotificationRead(userId, eventId)` ne fonctionne que pour une
  notification du destinataire, disponible, non annulée et accessible. Aucun
  résultat ne contient l'identité des autres destinataires.

## Limites importantes

* En dehors des tâches, volets et boards couverts par la migration `0022`, l'intégrateur doit
  appeler ces fonctions pour chaque type d'événement à couvrir et gérer les
  erreurs/reprises. Aucun push, email, scheduler ni écriture dans la table de
  notifications existante n'est fourni. Le rappel est
  créé à l'avance ; sa visibilité est filtrée à la lecture par l'horloge serveur.
* Pour les événements publiés avec `createEvent`, les abonnés sont sélectionnés lors de la création/reprise, pas à l'échéance.
  Un nouvel abonné ne reçoit pas automatiquement un rappel déjà créé ; une
  reprise du même événement peut l'ajouter. Se désabonner ne retire pas les
  notifications déjà créées. Après une perte puis une récupération d'accès,
  les anciennes préférences et notifications redeviennent visibles.
* Les contrôles se font avant chaque opération et à chaque lecture d'élément,
  mais ne sont pas atomiques avec les changements de droits ni avec les
  écritures SQL. Une révocation simultanée peut donc courir entre vérification
  et réponse/écriture. Pour une garantie stricte, sérialiser l'autorisation et
  l'opération avec les révocations dans une transaction/verrou partagé, au niveau
  de l'intégration ; le seul callback ne peut pas garantir cette atomicité.
* Publication et distribution ne sont pas transactionnelles : une erreur peut
  laisser une distribution partielle ; rejouer avec le même ID. Prévoir un
  mécanisme durable de reprise lié à l'action métier. Les événements annulés ne
  sont pas réactivables. Pas de pagination ni de suppression/rétention :
  prévoir les limites et le cycle de vie des données avant production.
* RLS sans politiques interdit l'accès direct aux rôles soumis à RLS ; le rôle
  serveur contournant RLS doit rester privé. Sans clés étrangères vers les
  tables métier, c'est à l'intégrateur de gérer suppressions, renommages,
  identifiants réutilisés et nettoyage autorisé.
