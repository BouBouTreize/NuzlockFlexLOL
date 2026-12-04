# Nuzlocke Flex

Un Nuzlocke League of Legends à 5 en file Flex classée.

## Lancer

Node 22 ou plus, aucune dépendance à installer.

```bash
npm start      # vraie API Riot, clé dans .env : API_RIOT=RGAPI-...
npm run demo   # sans Riot : comptes fictifs et boutons pour simuler les parties
npm test
```

Puis ouvrir http://localhost:3000.

| Variable (.env) | Défaut | Rôle |
|---|---|---|
| `API_RIOT` | | Clé API Riot principale |
| `API_RIOT2` | | Clé de secours (facultative) |
| `PORT` | `3000` | Port du serveur |
| `HOST` | `127.0.0.1` | `0.0.0.0` pour que d’autres machines accèdent au site |
| `POLL_SECONDS` | `30` | Fréquence de vérification des parties (minimum 15) |
| `DATA_DIR` | `data` | Dossier des comptes et des runs |

## Comptes

1. Chaque joueur crée un compte (identifiant et mot de passe) et associe son Riot ID. La propriété du compte Riot n’est pas vérifiée ; un même compte Riot ne peut être associé qu’une fois.
2. Un joueur lance une run en indiquant les Riot ID de ses 4 équipiers. Chacun retrouve la run sur la page « Mes runs » dès que son compte Riot est associé.
3. Une run n’est visible que par ses 5 joueurs. Chacun fait seul sa roulette et ses achats ; sa bourse, sa roulette et sa lootbox en cours sont masquées aux autres. Les champions, les gains et l’historique sont visibles par l’équipe. Seul le créateur peut abandonner la run.

## Règles

- 5 comptes Riot par run. Chaque joueur fait 3 fois une roulette de 5 champions et en garde un à chaque fois.
- 8 arènes, dans un ordre tiré au hasard à chaque run, puis la Ligue (Conseil des 4 et Maître, ordre fixe). Le nombre de victoires par arène est réglable.
- Seules les parties Flex classées jouées par les 5 dans la même équipe comptent. Les remakes sont ignorés.
- Victoire : chaque joueur reçoit en monnaie les LP qu’il a gagnés.
- Défaite : les champions joués meurent.
- Lootbox (50 LP par défaut) : 3 champions aléatoires que l’équipe n’a jamais eus, le joueur en garde un.
- Fin d’arène : chaque joueur reçoit une lootbox gratuite contenant uniquement des champions de la région de l’arène (pas pour les matchs de la Ligue). S’il n’en reste aucun, elle s’ouvre à tous les champions. Ces lootbox ne réservent pas leurs champions : le premier qui choisit l’emporte. Les régions sont dans `src/regions.json`.
- Champion au choix : n’importe quel champion jamais obtenu, pour 2,5 fois le prix d’une lootbox (125 LP par défaut).
- Champion non autorisé : la victoire est annulée ; en cas de défaite, le champion joué meurt quand même (il ne pourra plus être obtenu).
- La run est perdue si un joueur n’a plus de champion vivant ni assez de LP pour une lootbox.

## Clé de secours

Si `API_RIOT2` est renseignée, elle prend le relais quand la clé principale est refusée, expirée ou que l’appel échoue (erreur serveur, délai dépassé). La principale est retentée toutes les 5 minutes.

- Aucune bascule quand la limite de requêtes est atteinte : Riot n’autorise pas à cumuler des clés pour la contourner.
- Pendant la bascule, seuls les Riot ID déjà enregistrés sur le site fonctionnent.
- Si les deux clés appartiennent à des applications différentes, les identifiants de joueurs diffèrent ; le site les traduit grâce au Riot ID. Un joueur qui change de Riot ID pendant une panne ne sera pas reconnu.

## Limites

- Riot ne signale pas les parties : le serveur interroge l’API régulièrement. Un résultat apparaît après la fin de la partie, avec le délai de publication de Riot.
- L’API ne donne pas les LP d’une partie : ils sont calculés en comparant le classement avant et après. En placements, ou si le calcul est impossible, le gain est de 20 LP, marqué « estimé ».
- Une clé de développement Riot expire toutes les 24 h. Pour un usage durable, demander une clé « Personal » sur https://developer.riotgames.com.
- Pas de récupération de mot de passe.
- Le serveur parle en HTTP. Pour un accès par internet, le placer derrière un proxy HTTPS, sinon les mots de passe circulent en clair.
- Les données sont stockées dans `data/`.
