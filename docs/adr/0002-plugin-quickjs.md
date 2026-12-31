# 0002 : exécuter les extensions dans QuickJS

Remplace le choix « un Web Worker par plugin » de l'ADR 0001. Le broker de permissions reste le même.

## Contexte

Le sujet demande d'arrêter une extension qui consomme trop de ressources. Un Web Worker ne permet de
plafonner ni sa mémoire ni son temps processeur.

## Options

- Surveiller les temps de réponse au ping : détecte mal le processeur, pas du tout la mémoire.
- Un moteur QuickJS par extension côté Rust (`rquickjs`) : mémoire plafonnée, exécution interruptible.

## Choix

QuickJS, un thread par extension (`plugin_runtime.rs`) : 32 Mo de mémoire, 2 s d'exécution continue au
plus et 2,5 s par période de 10 s, 200 messages par tour.

## Conséquences

- L'API `epikodi` ne change pas, les extensions existantes non plus.
- `setTimeout`, `setInterval`, `URLSearchParams` et `toLocaleTimeString` (format français, sans `Intl`)
  sont fournis par `plugin_prelude.js`. Les autres API du navigateur n'existent pas.
- Compiler l'application demande un compilateur C.
