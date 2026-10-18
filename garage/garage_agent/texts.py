"""Fixed wording (questions, urgency labels, disclaimers) in French and English, the app's two languages."""

T = {
    "q_make": {"fr": "Quelle est la marque du véhicule ?", "en": "What is the make of the vehicle?"},
    "q_model": {"fr": "Quel est le modèle du véhicule ?", "en": "What is the model of the vehicle?"},
    "q_year": {"fr": "Quelle est l'année du véhicule ? (elle aide à trouver le bon manuel)",
               "en": "What year is the vehicle? (it helps find the right manual)"},
    "q_mileage": {"fr": "Quel est le kilométrage ?", "en": "What is the mileage?"},
    "q_anything": {"fr": "Décrivez le problème, ou ajoutez une photo du tableau de bord ou un enregistrement du moteur.",
                   "en": "Describe the problem, or add a dashboard photo or an engine-sound recording."},
    "note_no_manual": {"fr": "Le manuel de ce modèle n'est pas dans la base : la recherche utilisera les manuels de la marque.",
                       "en": "This model's manual is not in the database: the search will use the make's manuals."},
    "note_year": {"fr": "L'année indiquée sort de la période couverte par les manuels de ce modèle.",
                  "en": "The year given is outside the period covered by this model's manuals."},
    "urgency_stop": {"fr": "ARRÊT : ne roulez pas", "en": "STOP: do not drive"},
    "urgency_soon": {"fr": "À faire vérifier rapidement", "en": "Have it checked soon"},
    "urgency_monitor": {"fr": "À surveiller", "en": "Keep an eye on it"},
    "disclaimer": {"fr": "Pré-diagnostic, pas une décision de réparation. Seul un mécanicien peut confirmer la panne.",
                   "en": "Pre-diagnosis, not a repair decision. Only a mechanic can confirm the fault."},
    "unc_high": {"fr": "Plusieurs indices concordent, mais seul un contrôle à l'atelier peut le confirmer.",
                 "en": "Several clues agree, but only a workshop check can confirm it."},
    "unc_medium": {"fr": "Les indices vont dans ce sens, mais d'autres causes restent possibles.",
                   "en": "The clues point this way, but other causes remain possible."},
    "unc_low": {"fr": "Les informations sont insuffisantes pour être sûr : faites vérifier le véhicule.",
                "en": "There is not enough information to be sure: have the vehicle checked."},
    "unc_no_exact_manual": {"fr": "le manuel exact de votre véhicule n'a pas été trouvé",
                            "en": "your vehicle's exact manual was not found"},
    "unc_search_down": {"fr": "la recherche dans les manuels n'a pas répondu", "en": "the manual search did not respond"},
    "stop_message": {"fr": "Arrêtez-vous dès que possible en sécurité et coupez le moteur. Ne reprenez pas la route avant vérification.",
                     "en": "Stop as soon as it is safe and switch off the engine. Do not drive on before the fault is checked."},
    "soon_message": {"fr": "Faites vérifier le véhicule rapidement et conduisez prudemment.",
                     "en": "Have the vehicle checked soon and drive carefully."},
    "monitor_message": {"fr": "Rien d'urgent n'a été détecté ; surveillez l'évolution.",
                        "en": "Nothing urgent was detected; keep an eye on it."},
    "headline_none": {"fr": "Aucune cause précise n'a pu être identifiée.", "en": "No specific cause could be identified."},
    "headline_one": {"fr": "Cause la plus probable : {cause}.", "en": "Most likely cause: {cause}."},
    "todo_mechanic": {"fr": "Montrez l'ordre de travail (PDF) à votre mécanicien.",
                      "en": "Show the work order (PDF) to your mechanic."},
    "todo_oil": {"fr": "Vérifiez le niveau d'huile moteur froid, sur sol plat.",
                 "en": "Check the engine oil level with the engine cold, on level ground."},
    "todo_coolant": {"fr": "N'ouvrez jamais le bouchon du radiateur moteur chaud.",
                     "en": "Never open the radiator cap while the engine is hot."},
}

COLOURS = {"fr": {"red": "rouge", "amber": "orange", "green": "vert", "blue": "bleu", "white": "blanc"}}


def colour_name(c, lang):
    return COLOURS.get(lang, {}).get(c, c) if c else "?"


def t(key, lang, **kw):
    entry = T[key]
    s = entry.get(lang) or entry["fr"]
    return s.format(**kw) if kw else s


def reply_language(user_lang, ui_lang):
    """Language of the client message: the one the driver wrote in, else the app's language."""
    if user_lang in ("fr", "en"):
        return user_lang
    return ui_lang if ui_lang in ("fr", "en") else "fr"
