# ADR 0001 : comment les plugins sont isolés

- Statut : accepté (journal des décisions du projet : un fichier par décision dans `docs/adr/`)
- Contexte : le sujet demande un système de plugins conçu par le groupe, où un
  plugin défaillant ou malveillant ne peut ni faire planter le produit ni
  sortir de ses permissions, et où un plugin qui plante, se fige ou consomme
  trop de ressources est arrêté et l'utilisateur prévenu.

## Options

| Option | Pour | Contre |
| ------ | ---- | ------ |
| A. Lancer les plugins dans la webview principale (iframe ou direct) | le plus simple | aucune isolation : un plugin peut lire l'interface et l'IPC |
| B. Un Web Worker par plugin + un broker de permissions | pas de DOM, pas d'IPC Tauri, arrêtable (`terminate`), même langage que l'interface | la mémoire ne peut pas être plafonnée ; la barrière réseau dépend de la webview |
| C. Un moteur JS embarqué dans Rust (QuickJS) | limites strictes de mémoire et de processeur, sans webview | beaucoup plus de travail : un pont pour chaque API, un second runtime à tester et à empaqueter |
| D. Un processus par plugin | le plus fort | lourd, difficile à empaqueter sur deux systèmes |

## Décision

Option B, avec une défense en profondeur pour que le réseau ne dépende pas
seulement de la webview :

- la webview n'a aucune permission HTTP ; les plugins n'atteignent le réseau
  que par la commande Rust `plugin_fetch`, qui vérifie sa propre copie du
  consentement (voir [docs/plugins](../plugins/README.md#modèle-de-sécurité)) ;
- une CSP interdit les connexions externes et l'évaluation de texte, avec un
  test sur la configuration ;
- l'interface d'un plugin est une donnée (un arbre de composants validé),
  jamais du HTML.

## Preuves

Une suite d'attaques lancée dans un vrai Chromium
([sandbox-probe](../plugins/sandbox-probe/README.md)) a montré que la première
sandbox laissait passer `fetch` par la chaîne de prototypes et `import()`
quand il n'y avait pas de CSP, et rien avec la CSP. Les deux trous ont été
fermés indépendamment de la CSP (nettoyage des prototypes, refus d'`import()`
au démarrage), et la CSP est maintenant gardée par un test.

## Conséquences

- Un plugin qui se fige ou inonde l'app est arrêté (le heartbeat compte les
  pings manqués, pas le temps de l'horloge).
- La mémoire et le processeur « occupé mais qui rend la main » ne sont **pas**
  limités. Si cela compte pour le produit, passer à l'option C : le broker, le
  manifest et les commandes Rust restent, seul `Plugin.ts` change.
- La suite d'attaques a tourné dans Chromium et dans WebKitGTK 2.52.6 avec le
  même résultat (la CSP s'applique aux Workers blob dans les deux). macOS
  (WKWebView) n'a pas été testé. La porte réseau en Rust et la vérification de
  syntaxe ne dépendent pas de la façon dont la webview traite la CSP.
