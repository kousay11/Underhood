# Installer et lancer UnderHood — CPU ou NVIDIA GPU

Ce guide accompagne le lanceur. Le README principal n'a pas été modifié.

## Ce qui est prêt et ce qui reste privé

Le snapshot `rag-data-v1` contient 101 417 points de `manuals_structure` (textes, métadonnées et vecteurs). Sa restauration et les recherches dense/sparse ont été vérifiées dans Qdrant 1.19.2 isolé. L'installation ne lance jamais `ingest_qdrant.py`.

Les fichiers sont actuellement **locaux, non publiés**, sous `dist-assets/rag-data-v1`. Une installation nécessite `--assets-dir` tant que les URL de téléchargement restent nulles dans `scripts/assets-manifest.json`. Vérifier les droits de redistribution avant toute Release publique. Le clone du code, seul, ne suffit donc pas encore.

La distribution comprend le snapshot, YOLO, AST audio, les petits fichiers de référence du RAG, un manifeste et SHA256SUMS. Elle exclut les secrets, historiques, données d'entraînement et `.venv`. BGE-M3 et le reranker sont téléchargés depuis Hugging Face à des révisions fixées.

## Prérequis

- Python **3.12**, Git, Node.js **24 >=24.3.0**, npm et Docker avec Compose v2.
- Linux : Python doit disposer du module `venv`. Docker doit être accessible à l'utilisateur.
- Windows : Docker Desktop démarré avec les conteneurs Linux, Python accessible par `py -3.12` ou `python`. PowerShell est pris en charge par le lanceur ; l'exécution Windows doit encore être validée sur une machine Windows.
- Profil GPU : NVIDIA, pilote compatible PyTorch 2.11.0 CUDA 12.8. Le script vérifie une véritable opération CUDA et refuse ce profil si elle échoue.
- Une clé OpenRouter personnelle (Ling et d1 restent distants). Internet est nécessaire pour l'installation et les diagnostics OpenRouter.
- Prévoir des ressources de stockage : le checkout de développement actuel occupe environ 17 Gio avant les archives de distribution. Ce n'est pas un minimum matériel mesuré pour les nouvelles installations. Le script vérifie une marge disque mais les modèles et archives restent volumineux.

## Première installation Linux

```bash
git clone https://github.com/mohamedkhayat/5DS-DL.git
cd 5DS-DL
# Choisir UNE des deux commandes :
bash scripts/garage.sh setup --profile cpu --assets-dir /chemin/rag-data-v1
bash scripts/garage.sh setup --profile gpu --assets-dir /chemin/rag-data-v1
```

Après publication des fichiers et mise à jour du manifeste, `--assets-dir` pourra être omis. Le dossier local doit contenir `manifest.json`, `perception-models.zip` et `manuals_structure.snapshot`.

La clé OpenRouter est demandée sans affichage si elle est absente. Pour une exécution non interactive, renseigner `LLM_API_KEY` dans `backend/.env` ou l'environnement du processus. Ne jamais placer la clé dans une commande ou dans Git.

## Première installation Windows

```powershell
git clone https://github.com/mohamedkhayat/5DS-DL.git
cd 5DS-DL
# Choisir cpu ou gpu :
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/garage.ps1 setup --profile cpu --assets-dir C:\UnderHood\rag-data-v1
```

`ExecutionPolicy Bypass` s'applique uniquement au processus lancé, sans changer la politique système.

## Utilisation quotidienne

Linux :

```bash
bash scripts/garage.sh start
bash scripts/garage.sh status
bash scripts/garage.sh logs --service backend
bash scripts/garage.sh logs --service rag
bash scripts/garage.sh logs --service mobile
bash scripts/garage.sh stop
```

Windows :

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/garage.ps1 start
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/garage.ps1 status
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/garage.ps1 logs --service backend
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/garage.ps1 stop
```

Si plusieurs interfaces réseau sont détectées, choisir l'adresse Wi-Fi affichée :

```bash
bash scripts/garage.sh start --host-ip 192.168.1.20
```

Le lanceur affiche le lien web PC, téléphone et le lien `exp://` pour Expo Go. Le téléphone doit être sur le même réseau. Autoriser le backend (8000) et Expo (8081) dans le pare-feu local si nécessaire. Qdrant (6333/6334) et le RAG (8010) restent sur localhost. Le QR/lien Expo ne signifie pas que le frontend est publié sur Internet.

## Installation existante et changement de profil

Arrêter d'abord RAG/backend/Expo lancés manuellement avec Ctrl+C. `setup` refuse de modifier leurs dépendances tant que leurs ports sont occupés. Qdrant peut rester démarré si son stockage appartient au même checkout.

```bash
bash scripts/garage.sh setup --profile gpu --assets-dir ./dist-assets/rag-data-v1
bash scripts/garage.sh start --host-ip 192.168.1.20
```

Le script garde les clés et réglages applicatifs sans rapport avec le profil, mais met à jour les choix CPU/GPU et les modèles prévus (Ling/d1 OpenRouter, YOLO/AST local). Un `.env.local` existant doit être intégré explicitement avant setup pour éviter des priorités contradictoires.

Une collection existante compatible est conservée, jamais écrasée. Les modèles locaux différents de ceux de l'archive sont également conservés, avec une erreur explicite. Une nouvelle commande setup ne relance pas l'indexation.

Le profil CPU désactive le reranker et place les modèles locaux sur CPU. Le profil GPU active le reranker, avec placement automatique selon la VRAM libre. `status` affiche les appareils réellement utilisés. Les deux profils utilisent BGE-M3 et le même snapshot.

`stop` arrête uniquement les processus identifiés comme démarrés par le lanceur. Un Qdrant déjà actif avant le lanceur est externe et reste actif. Les PID sont contrôlés avec leur date de création. `.garage/` conserve configuration, identité des processus, téléchargements et logs ; ne pas le supprimer pendant l'exécution.

## Préparer une distribution suivante

Sans ingestion concurrente, Qdrant démarré :

```bash
python3 scripts/garage.py prepare-release --version rag-data-v2
```

Sous Windows utiliser `py -3.12` à la place de `python3`. La commande exporte le snapshot, archive uniquement les fichiers autorisés, crée un Qdrant temporaire à port aléatoire, restaure la collection, vérifie son nombre de points et les deux index, puis arrête cette instance. Elle met à jour le manifeste du code uniquement après vérification. Elle ne publie rien.

Après vérification des droits : joindre les fichiers à une Release publique, renseigner les deux URL de fichiers dans le manifeste, puis mettre `public_release_approved` à `true`. Garder les tailles et SHA-256 des archives inchangés ; recalculer SHA256SUMS si le manifeste distribué est modifié. Livrer le code et le manifeste correspondant ensemble. Le snapshot complet contient les textes des manuels, pas uniquement des vecteurs.

## Vérifications et limites

Tests automatiques :

```bash
.venv/bin/python -m pytest scripts/tests -q
```

Les versions Python principales sont contraintes par `scripts/constraints.txt`; PyTorch est installé séparément selon le profil. Des différences de dépendances système peuvent encore exiger une validation Windows. Aucune installation automatique de pilote NVIDIA ou modification du système n'est effectuée.

Les tests de pipeline existants utilisent principalement des doubles de test. Ils ne remplacent pas un diagnostic réel ni la validation manuelle du téléphone. Les résultats réellement exécutés lors de la préparation sont consignés dans `docs/VALIDATION_INSTALLATION.md`.
