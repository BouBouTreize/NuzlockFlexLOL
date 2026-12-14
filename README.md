# Nuzlocke Flex

Un Nuzlocke League of Legends, à 5 en file Flex classée, en duo ou en solo (classée Solo/Duo ou draft normale).

## Lancer

Node 22 ou plus et une base PostgreSQL.

```bash
npm install
cp .env.example .env     # puis remplir API_RIOT
docker compose up -d     # PostgreSQL local
npm run db:migrate       # crée les tables
npm start
npm test
```

Puis ouvrir http://localhost:3000.

Le front (React + Vite) est dans `web/` ; `npm start` et `npm run demo` le construisent dans `dist/` avant de lancer le serveur. Pour le modifier avec rechargement instantané, laisser le serveur tourner et lancer `npm run dev` dans un second terminal, puis ouvrir http://localhost:5173.

Pour la démo (sans Riot : comptes fictifs et boutons pour simuler les parties), il faut une base séparée :

```bash
docker compose exec db createdb -U nuzlocke nuzlocke_demo
DATABASE_URL=postgresql://nuzlocke:nuzlocke@localhost:5432/nuzlocke_demo DIRECT_URL=postgresql://nuzlocke:nuzlocke@localhost:5432/nuzlocke_demo npm run db:migrate
npm run demo
```

| Variable (.env) | Défaut | Rôle |
|---|---|---|
| `DATABASE_URL` | | Base PostgreSQL (URL poolée en production) |
| `DIRECT_URL` | | Connexion directe, pour les migrations (identique à `DATABASE_URL` en local) |
| `DEMO_DATABASE_URL` | | Base utilisée par `npm run demo` |
| `API_RIOT` | | Clé API Riot principale |
| `API_RIOT2` | | Clé de secours (facultative) |
| `CRON_SECRET` | | Protège `/api/cron` (facultatif) |
| `PORT` | `3000` | Port du serveur (hors Vercel) |
| `HOST` | `127.0.0.1` | `0.0.0.0` pour que d’autres machines accèdent au site (hors Vercel) |
| `POLL_SECONDS` | `30` | Délai minimum entre deux vérifications d’une run (minimum 15) |
| `DATA_DIR` | `data` | Cache de la liste des champions |

## Déployer sur Vercel

1. Créer une base PostgreSQL (par exemple Neon, depuis l’onglet *Storage* de Vercel).
2. Dans *Settings → Environment Variables* : `DATABASE_URL` (URL poolée), `DIRECT_URL` (URL directe), `API_RIOT`, et au besoin `API_RIOT2` et `CRON_SECRET`.
3. Créer les tables depuis sa machine : `DATABASE_URL="…" DIRECT_URL="…" npm run db:migrate`.
4. Pousser le repo : Vercel redéploie.

Pour reprendre les anciens fichiers `data/users.json` et `data/runs.json` : `DATABASE_URL="…" DIRECT_URL="…" npm run db:import`.

Sur Vercel, les parties ne sont recherchées que lorsqu’une page de run est ouverte. Pour suivre aussi quand personne ne regarde, faire appeler `GET /api/cron` chaque minute par un planificateur externe, avec l’en-tête `Authorization: Bearer <CRON_SECRET>`.

## Comptes

1. Chaque joueur crée un compte (identifiant et mot de passe) et associe jusqu’à 3 Riot ID. La propriété d’un compte Riot n’est pas vérifiée ; un même compte Riot ne peut être associé qu’une fois. Dans une run, chacun joue avec n’importe lequel de ses comptes de la même région : champions et bourse sont communs. Un compte ajouté en cours de run ne compte que pour les parties suivantes.
2. Un joueur lance une run en indiquant les Riot ID de ses 4 équipiers. Chacun retrouve la run sur la page « Mes runs » dès que son compte Riot est associé.
3. Une run n’est visible que par ses 5 joueurs. Chacun fait seul sa roulette et ses achats ; sa bourse, sa roulette et sa lootbox en cours sont masquées aux autres. Les champions, les gains et l’historique sont visibles par l’équipe. Seul le créateur peut abandonner la run ou remplacer un équipier. Le remplaçant hérite de tout (champions, morts compris, bourse, lootbox, rôle) ; une partie lancée avant le remplacement compte encore avec l’ancien joueur.

## Administration

`npm run db:admin -- identifiant` donne les droits d’admin à un compte existant (`--retirer` pour les enlever). L’onglet *Admin* permet alors de voir les comptes, de dissocier les Riot ID et de supprimer un compte. Les runs d’un compte supprimé sont conservées.

## Règles

- 5 comptes Riot par run. Chaque joueur fait 3 fois une roulette de 5 champions et en garde un à chaque fois. Une fois, à la place de sa première ou de sa deuxième roulette, il peut désigner 3 champions et en recevoir un au hasard : il n’a alors que 2 starters.
- 8 arènes puis la Ligue (Conseil des 4 et Maître). À chaque run, 12 régions sont mélangées : 8 deviennent des arènes, les 4 autres forment le Conseil. Le nombre de victoires par arène est réglable ; le Conseil et le Maître se jouent en une victoire, quels que soient les réglages.
- Dernière boutique : au 8e badge, chaque joueur ouvre ses lootbox, dépense ses PokéDollars puis confirme. Quand tous ont confirmé, la boutique (lootbox et champion au choix) ferme définitivement et le Conseil commence. Aucune partie jouée avant ne compte, et ensuite un joueur sans champion vivant met fin à la run.
- Difficulté au choix à la création. **Facile** : avant sa draft, chacun choisit un rôle différent et n’obtient que des champions de ce rôle (liste dans `src/roles.json`) ; le rôle joué en partie n’est pas contrôlé. **Normal** : tous les champions, chacun joue le rôle qu’il veut. **Difficile** : un rôle (Top, Jungle, Mid, ADC, Support) est tiré au hasard pour chaque joueur, puis retiré après chaque partie jouée à 5. Avec un mauvais rôle, ou si la partie est lancée avant le tirage, la victoire est annulée. Le rôle joué est celui que Riot détecte.
- En équipe, seules les parties Flex classées jouées par les 5 dans la même équipe comptent. Les remakes sont ignorés.
- En solo et en duo, le type de partie est choisi à la création : classée Solo/Duo ou draft normale. Seules les parties de cette file comptent, et en duo les deux joueurs doivent être dans la même équipe. Les règles sont les mêmes ; avec le bonus de performance, chacun est comparé aux 5 joueurs de son équipe.
- Victoire : chaque joueur gagne 20 PokéDollars, la monnaie du jeu. C’est un montant fixe : le classement Riot n’est pas consulté.
- **Bonus de performance** (case à cocher à la création) : victoire, 30 PokéDollars au meilleur joueur et 15 au moins bon ; défaite, 10 PokéDollars au meilleur s’il jouait un champion autorisé. La note (`src/performance.js`) est la moyenne de la partie découpée en tranches de 5 minutes : phase de lane (jusqu’à 15 min), dégâts, participation aux kills, kills, assists, moins une pénalité pour les morts.
- Défaite : les champions joués meurent.
- Lootbox (20 PokéDollars) : 3 champions aléatoires que l’équipe n’a jamais eus, le joueur en garde un.
- Fin d’arène : chaque joueur reçoit une lootbox gratuite contenant uniquement des champions de la région de l’arène (pas pour les matchs de la Ligue). S’il n’en reste aucun, elle s’ouvre à tous les champions. Ces lootbox ne réservent pas leurs champions : le premier qui choisit l’emporte. Les régions sont dans `src/regions.json`.
- Lootbox d’une région : 3 champions de la région choisie, pour 1,5 fois le prix d’une lootbox (30 PokéDollars). Comme celles d’arène, elle ne réserve pas ses champions. Les champions absents de `src/regions.json` forment la région Runeterra.
- Champion au choix : n’importe quel champion jamais obtenu, pour 2,5 fois le prix d’une lootbox (50 PokéDollars).
- Champion non autorisé : la victoire est annulée ; en cas de défaite, le champion joué meurt quand même (il ne pourra plus être obtenu).
- La run est perdue si un joueur n’a plus de champion vivant ni assez de PokéDollars pour une lootbox.

## Clé de secours

Si `API_RIOT2` est renseignée, elle prend le relais quand la clé principale est refusée, expirée ou que l’appel échoue (erreur serveur, délai dépassé). La principale est retentée toutes les 5 minutes.

- Aucune bascule quand la limite de requêtes est atteinte : Riot n’autorise pas à cumuler des clés pour la contourner.
- Pendant la bascule, seuls les Riot ID déjà enregistrés sur le site fonctionnent.
- Si les deux clés appartiennent à des applications différentes, les identifiants de joueurs diffèrent ; le site les traduit grâce au Riot ID. Un joueur qui change de Riot ID pendant une panne ne sera pas reconnu.

## Limites

- Riot ne signale pas les parties : le site interroge l’API régulièrement. Un résultat apparaît après la fin de la partie, avec le délai de publication de Riot.
- Une clé de développement Riot expire toutes les 24 h. Pour un usage durable, demander une clé « Personal » sur https://developer.riotgames.com.
- Pas de récupération de mot de passe.
- Hors Vercel, le serveur parle en HTTP. Pour un accès par internet, le placer derrière un proxy HTTPS, sinon les mots de passe circulent en clair.
