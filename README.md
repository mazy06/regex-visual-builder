<div align="center">

<img src="icon.svg" alt="" width="96">

# Regex Visual Builder

**Crée une expression régulière sans connaître la syntaxe, et comprends celles des autres grâce à un schéma et une explication en français.**

[**Essayer en ligne ↗**](https://mazy06.github.io/regex-visual-builder/) · [Installation](#installation) · [Créer](#créer-une-expression) · [Comprendre](#comprendre-une-expression) · [Limites](#limites)

[![build](https://github.com/mazy06/regex-visual-builder/actions/workflows/build.yml/badge.svg)](https://github.com/mazy06/regex-visual-builder/actions/workflows/build.yml)
![Sans installation](https://img.shields.io/badge/installation-aucune-brightgreen)
![macOS · Windows · Linux](https://img.shields.io/badge/macOS%20%C2%B7%20Windows%20%C2%B7%20Linux-lightgrey)
[![Licence MIT](https://img.shields.io/badge/licence-MIT-lightgrey)](LICENSE)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/regex-sombre.png">
  <img src="docs/regex-clair.png" alt="Schéma d'une expression régulière avec ses blocs, son texte de test et son explication" width="850">
</picture>

[Application de bureau](https://github.com/mazy06/regex-visual-builder/releases/tag/desktop-1.0.0) · [Code signing policy](CODE_SIGNING.md)

</div>

## Installation

Il n'y en a pas : [ouvre la version en ligne](https://mazy06.github.io/regex-visual-builder/) dans ton navigateur.

Pour l’utiliser hors ligne, télécharge [l’application Windows ou macOS](https://mazytoufik.com/projets/regex-visual-builder#installation).

Dans les deux cas, **ton texte ne quitte jamais ton ordinateur** : tout le travail se fait dans la page, qui n'envoie rien et ne contient aucun suivi.

## Créer une expression

- **Avec des blocs** : choisis « chiffre », « lettre », « un mot parmi »…, indique combien de fois, et nomme ce que tu veux récupérer.
- **Avec des exemples** : écris `FA-2026-001` et `FA-2025-417`, l'outil trouve `^FA-\d{4}-\d{3}$`.
- **À partir d'une expression existante** : colle-la, puis clique sur **Convertir l'expression en blocs** pour la modifier sans toucher à la syntaxe.
- **Avec un modèle** : e-mail, téléphone, date, UUID, adresse IP, montant et d'autres, chacun testé sur des exemples justes et faux.

## Comprendre une expression

- **Schéma** : suis les flèches de gauche à droite. Une branche est un choix, une boucle est une répétition, un chemin au-dessus veut dire « facultatif ».
- **Explication** : chaque morceau est décrit en français. Passe la souris dessus pour le voir dans le schéma.
- **Test en direct** : les résultats sont surlignés, et les groupes sont rangés dans un tableau.
- **Pièges signalés** : `[A-z]`, un point oublié dans `exemple.com`, `^a|b$`, ou une répétition dans une répétition.
- **Recherche trop lente arrêtée** : certaines expressions peuvent bloquer un programme. Ici, la recherche s'arrête après une seconde et te prévient.

## Utiliser le résultat

L'onglet **Code** donne le code prêt à coller pour JavaScript, Java, Python et PostgreSQL. Les différences de syntaxe sont traduites : `(?<nom>…)` devient `(?P<nom>…)` en Python, `\b` devient `\y` dans PostgreSQL, et les barres obliques sont doublées en Java. Ce qui ne peut pas être traduit est signalé.

## Limites

- L'expression s'écrit avec la syntaxe JavaScript. Les particularités d'autres langages, comme `(?>…)` ou `a++` en Java, sont refusées.
- Le test en direct utilise le moteur JavaScript du navigateur.
- « Avec des exemples » propose un point de départ : vérifie-le avec des textes qui doivent être refusés.
- Quand aucun bloc ne convient, par exemple pour `(?=…)`, le morceau est gardé tel quel dans un bloc « Expression libre ».
- Les modèles vérifient la forme, pas l'existence : le 31/02 est accepté comme date.

## Développement

Les tests demandent Node.js 20 ou plus, sans rien installer :

```bash
node --test
```

`core.js` contient l'analyse, le schéma et la génération, `app.js` l'interface.

## Licence

[MIT](LICENSE)
