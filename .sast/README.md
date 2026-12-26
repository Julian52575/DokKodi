# `.sast/` — Analyse statique de sécurité (SAST)

Configuration, scripts de rapport et rapports commités pour
[`ci-sast.yml`](../.github/workflows/ci-sast.yml).

| Secret | Active |
| ------ | ------ |
| *(aucun)* | CodeQL sur chaque PR prête et chaque push sur `main` ; résultats dans le résumé du run |
| `SONARQUBE_TOKEN` | l'analyse SonarQube Cloud + Quality Gate |
| `SAST_REPORT_TOKEN` | le commit des rapports dans `.sast/report/` à chaque push sur `main` |

Les brouillons et les PR de forks sont sautés et restent verts. Pour que le
SAST bloque les fusions, ajoutez `ci-sast-required` à
`required_status_checks` dans `.github/rulesets/main.json`.

```
sonar-project.properties   réglages SonarQube
codeql-config.yml          chemins et suite de requêtes CodeQL
bin/*-report.sh            transforment la sortie de chaque outil en report/<tool>/
report/<tool>/             summary.md, badge.svg (intégrable), JSON/SARIF brut
openssf/SCORECARD.md       résumé hebdomadaire OpenSSF Scorecard (openssf-scorecard.yml)
```

## Commit des rapports

Les PR n'écrivent que le résumé dans le résumé du run. À chaque push sur
`main`, le job `commit-reports` commite le rapport de chaque outil en un seul
commit `[skip ci]`, poussé avec `SAST_REPORT_TOKEN` (PAT fine-grained,
*Contents : read and write*). `[skip ci]` et un `paths-ignore` sur
`.sast/report/**` évitent une boucle de déclenchements. Si un ruleset protège
`main`, donnez un contournement au compte du PAT — et notez que ces commits ne
sont pas signés.

## CodeQL

Tourne avec `build-mode: none` et `upload: never` : il ne demande ni GitHub
Advanced Security ni le code scanning. Le job échoue sur tout résultat de
sévérité **error** ; les warnings et les notes sont seulement signalés.

- **Langages :** `languages:` dans `ci-sast.yml` (`actions, javascript-typescript, rust`).
  Les langages compilés peuvent demander un autre
  [build mode](https://docs.github.com/fr/code-security/code-scanning/creating-an-advanced-setup-for-code-scanning/codeql-code-scanning-for-compiled-languages).
- **Chemins et suite de requêtes :** [`codeql-config.yml`](./codeql-config.yml)
  ([référence](https://docs.github.com/fr/code-security/code-scanning/creating-an-advanced-setup-for-code-scanning/customizing-your-advanced-setup-for-code-scanning)).
- **Onglet Security :** passez à `upload: always` et accordez
  `security-events: write` ; désactivez d'abord le *default setup* du code
  scanning de GitHub.

## SonarQube Cloud

1. Créez une organisation et un projet sur <https://sonarcloud.io>, et
   **désactivez l'Automatic Analysis** (elle entre en conflit avec l'analyse
   de la CI).
2. Ajoutez le token d'analyse comme secret `SONARQUBE_TOKEN`.
3. Vérifiez les clés d'organisation et de projet dans
   `sonar-project.properties`.
4. Attendez qu'un run passe sur `main` avant d'attendre l'analyse des PR.

Le job échoue quand la Quality Gate échoue. SonarQube ne fait qu'importer la
couverture : le job lance donc `npm test` dans `desktop/` et `mobile/` avant
l'analyse, et reçoit celle du crate Rust du job `rust-coverage`
(`cargo llvm-cov` ; en local : `just desktop-rust-coverage`). Clippy n'est pas
relancé ici : `ci.yml` s'en charge.

Quand un dossier de code est ajouté, déplacé ou supprimé, mettez à jour
`sonar.sources` et `sonar.tests` : l'analyse échoue si un chemin n'existe pas,
et ignore sans rien dire un dossier absent de la liste. Paramètres :
[paramètres d'analyse](https://docs.sonarsource.com/sonarqube-cloud/advanced-setup/analysis-parameters/).
