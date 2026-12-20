# Dofus Overlay — guide pas à pas

Petite fenêtre toujours au premier plan, à garder à côté de Dofus. Elle est **totalement séparée du jeu** : elle ne lit pas, ne modifie pas et ne se branche pas sur Dofus. C'est un bloc-notes de guide.

Le **guide Ganymède complet** (446 blocs, plus de 47 000 étapes) est intégré.

## Installation (Windows, macOS, Linux)

1. Installe Node.js (version LTS) : https://nodejs.org
2. Dans ce dossier, ouvre un terminal :

        npm install
        npm start

3. Pour créer un .exe portable (Windows) : `npm run build` (le fichier apparaît dans `dist/`).
4. Pour lancer les tests de la logique : `npm test`.

## Utilisation

**Onglet Guide** : l'étape à faire est toujours affichée en grand, avec les infos qui la concernent et les étapes suivantes. Pas besoin de déplier quoi que ce soit.

- **Fait ✓** : valide l'étape et passe à la suivante. **Retour** : revient d'une étape (et la décoche).
- Les coordonnées **[x,y]** sont cliquables : un clic copie `x,y`.
- Ta position est sauvegardée : tu reprends là où tu t'es arrêté.

**Onglet Liste** : tous les blocs, groupés par section. Recherche dans les titres **et** dans le texte des étapes. Le bouton ▶ d'une étape fait reprendre le guide à cet endroit.

**Onglet Quotidien** : Almanax, chasse au trésor, Dopeul. « Nouveau jour » décoche tout.

**⚙ Outils** : ajouter une quête, importer, exporter, vider, opacité, taille du texte.

## Raccourcis (marchent même quand Dofus a le focus)

| Raccourci | Action |
|---|---|
| Ctrl+Maj+PageBas / PageHaut | Étape suivante / précédente |
| Ctrl+Maj+G | Copier les coordonnées de l'étape |
| Ctrl+Maj+O | Souris traversante (pour cliquer dans le jeu) |
| Ctrl+Maj+H | Afficher / masquer l'overlay |

Ils se modifient en haut de `main.js` (constante `SHORTCUTS`).

Dofus doit être en **fenêtré** ou **plein écran fenêtré (borderless)** : un overlay ne s'affiche pas par-dessus le plein écran exclusif.

## Importer d'autres quêtes

Format JSON (les étapes peuvent être du texte simple ou `{ "t": "texte", "done": false }`) :

    [
      {
        "id": "identifiant-unique",
        "name": "Nom de la quête",
        "zone": "Astrub",
        "level": 20,
        "notes": "Conseils, positions, etc.",
        "steps": ["Étape 1", "Étape 2", "Étape 3"]
      }
    ]

Importer deux fois le même `id` met à jour le texte et **conserve ta progression**. Pour qu'une quête soit un « quotidien », ajoute `"daily": true`.

Dans les `notes`, les lignes de la forme `GP9·21 — texte` sont affichées automatiquement avec l'étape n° 21 du bloc.

## Sauvegarde

Tes données sont dans le dossier de l'application (`data.json`). L'écriture est atomique et une copie `data.json.bak` est faite à chaque lancement. Si `data.json` est illisible, il est mis de côté (`data.corrompu-…json`) au lieu d'être écrasé. La position et la taille de la fenêtre sont mémorisées.
