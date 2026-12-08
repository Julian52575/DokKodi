# `.sast/` — Tests de sécurité statiques (SAST)

Configuration, scripts de rapport et rapports commités pour
[`ci-sast.yml`](../.github/workflows/ci-sast.yml).

| Secret | Active |
| ------ | ------ |
| *(aucun)* | CodeQL sur chaque PR prête et chaque push sur `main` ; résultats dans le résumé du run |
| `SONARQUBE_TOKEN` | analyse SonarQube Cloud + Quality Gate |
| `SAST_REPORT_TOKEN` | commit des rapports dans `.sast/report/` à chaque push sur `main` |

Les brouillons et les PR de forks sont ignorés et restent au vert. Pour que le
SAST bloque les fusions, ajouter `ci-sast-required` à
`required_status_checks` dans `.github/rulesets/main.json`.

```
sonar-project.properties   réglages SonarQube
codeql-config.yml          chemins / suite de requêtes CodeQL
bin/*-report.sh            transforment la sortie de chaque outil en report/<tool>/
report/<tool>/             summary.md, badge.svg (intégrable), JSON/SARIF bruts
openssf/SCORECARD.md       résumé hebdomadaire OpenSSF Scorecard (openssf-scorecard.yml)
```

## Comment les rapports sont commités

Les PR n'écrivent que le résumé dans le résumé du run. Sur un push sur `main`,
le job `commit-reports` commite les rapports de tous les outils en un seul
commit `[skip ci]`, poussé avec `SAST_REPORT_TOKEN` (PAT fine-grained,
*Contents: read and write*). `[skip ci]` et un `paths-ignore` sur
`.sast/report/**` empêchent une boucle de déclenchements. Si un ruleset
protège `main`, accorder un contournement au compte du PAT — et noter que ces
commits ne sont pas signés.

## CodeQL

Tourne avec `build-mode: none` et `upload: never`, donc ne nécessite ni GitHub
Advanced Security ni le code scanning. Le job échoue sur tout résultat de
sévérité **error** ; les warnings et notes sont seulement signalés.

- **Langages :** `languages:` dans `ci-sast.yml` (`actions, javascript-typescript, rust`).
  Les langages compilés peuvent nécessiter un autre
  [build mode](https://docs.github.com/fr/code-security/code-scanning/creating-an-advanced-setup-for-code-scanning/codeql-code-scanning-for-compiled-languages).
- **Chemins et suite de requêtes :** [`codeql-config.yml`](codeql-config.yml)
  ([référence](https://docs.github.com/fr/code-security/code-scanning/creating-an-advanced-setup-for-code-scanning/customizing-your-advanced-setup-for-code-scanning)).
- **Onglet Security :** mettre `upload: always` et accorder
  `security-events: write` ; désactiver d'abord la *default setup* du code
  scanning de GitHub.

## SonarQube Cloud

1. Créer une organisation et un projet sur <https://sonarcloud.io>, et
   **désactiver Automatic Analysis** (elle entre en conflit avec l'analyse en CI).
2. Ajouter le token d'analyse comme secret `SONARQUBE_TOKEN`.
3. Vérifier les clés d'organisation et de projet dans `sonar-project.properties`.
4. Laisser un run aboutir sur `main` avant d'attendre l'analyse des PR.

Le job échoue quand la Quality Gate échoue. La couverture doit être générée
dans le job — SonarQube ne fait qu'importer les rapports. Paramètres :
[analysis parameters](https://docs.sonarsource.com/sonarqube-cloud/advanced-setup/analysis-parameters/).
