# Validation du lanceur — 22 octobre 2026

## Vérifications exécutées

- **23 tests du lanceur réussis** : sommes de contrôle, téléchargements incomplets, espace insuffisant, extraction limitée aux fichiers autorisés, conservation des modèles existants, protection des chemins, clés conservées, PID réutilisé, conteneur étranger, chemins Docker Desktop Windows, ports externes et démarrage/redémarrage/arrêt avec de vrais processus HTTP sur des ports isolés.
- **53 tests backend/RAG réussis** avec le cache Hugging Face hors ligne. Un avertissement préexistant du filtre mel audio reste présent.
- Vérification statique des nouveaux scripts et syntaxe Bash réussies. Résolution `pip install --dry-run` cohérente avec les contraintes dans l'environnement existant.
- Export réel de `manuals_structure` depuis Qdrant **1.19.2** ; restauration dans un nouveau conteneur temporaire, **101 417 points** retrouvés ; recherche dense et sparse réussie. Conteneur temporaire arrêté et supprimé ensuite.
- Snapshot : **892 179 968 octets**. Archive modèles/références : **341 540 168 octets**. SHA-256 et noms enregistrés dans le manifeste. Archive inspectée : aucun `.env`, diagnostic, cache, environnement Python ou fichier `training_args.bin`.
- Les quatre modèles locaux ont été chargés. Une inférence BGE-M3 et une inférence reranker ont réussi. Lors de ce test, le seuil de VRAM libre a entraîné un repli CPU, sans interrompre les services GPU déjà actifs.
- Opération matricielle CUDA réelle réussie sur le GPU disponible.
- Frontend Expo : HTTP 200 sur la page web ; aucun contrôle visuel interactif effectué.
- Diagnostic réel via les services existants : texte synthétique + `backend/tests/assets/dashboard.jpg` + `engine_idle.m4a`. Statut **done**, étapes intake/vision/audio/diagnostic/critic/writer terminées, erreurs vides, PDF produit. Identifiant local : `b3c43228aa38` (dossier exclu de Git et des archives).

## Mesures, pas des minima garantis

- Diagnostic multimodal complet : **226,59 secondes** sur les services existants, appels OpenRouter inclus. Cette mesure unique ne permet pas de comparer CPU et GPU.
- Chargement séquentiel de contrôle + inférences BGE/reranker : **5,6 secondes** dans l'environnement et le cache déjà présents ; RSS final du processus de contrôle : **1 305 MiB**. Ce n'est ni un démarrage à froid complet ni la consommation maximale.
- RSS observé après le diagnostic : RAG environ **2 480 MiB**, backend environ **1 987 MiB**.
- GPU observé : **2 425 MiB libres sur 7 708 MiB**, système et autres processus inclus. Ne pas interpréter cette différence comme une mesure isolée des seuls modèles.

## Limites restant à valider

- Pas d'installation complète de toutes les dépendances dans un clone vierge : la résolution a été vérifiée dans l'environnement existant ; la restauration de la base a, elle, été effectuée dans une instance Qdrant neuve.
- Pas de machine Windows disponible : wrapper PowerShell fourni, logique de chemins testée, mais installation et démarrage Windows non exécutés.
- Pas de diagnostic complet mesuré avec une installation PyTorch CPU uniquement.
- Pas de test manuel du téléphone ni de nouvelle interaction visuelle dans le navigateur.
- Les services actuels ont été reconnus comme externes au lanceur et conservés. Le démarrage/arrêt automatisé a été testé avec de vrais processus de test, pas en redémarrant ces services de l'utilisateur.
- Publication GitHub non effectuée : les droits du corpus/modèles restent à vérifier. Les URL du manifeste restent nulles ; utiliser `--assets-dir` avec le dossier local préparé.

Le README principal et les clés existantes n'ont pas été modifiés. Les artefacts de distribution restent sous `dist-assets/rag-data-v1`, ignorés par Git.
