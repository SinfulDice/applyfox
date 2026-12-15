# Journal — applyfox
*Une entrée par session, ajoutée par /fin. La plus récente en bas.*

## 2026-12-15
- Fait : création du projet, lecture du sujet, choix de la stack et du périmètre.
- Décisions : Node + Fastify + Drizzle + Zod ; cibles HelloWork + 1 ATS ; génération et extraction de CV en v1 ; push après chaque commit pour ce projet.
- Problèmes : oral le 17/12 le même jour que l'entretien Appeliance (horaires à vérifier).
- Fait (suite) : base, Docker Compose, API (auth, profil, réponses, candidatures transactionnelles), extension Firefox (remplissage, popup, options), CV (import et extraction par règles, listes, génération PDF à deux colonnes, adaptation à l'offre, CV envoyé gardé avec la candidature), IA optionnelle via la passerelle `ai.chalumoid.fr` (notes, résumé, lecture de l'offre, champs inconnus, relecture du CV). Spécification R1–R47, tests : api 164, extension 39 + e2e 6.
- Décisions (suite) : extraction du CV par règles avec validation obligatoire ; `pdftotext -raw` pour les CV à colonnes ; sélection par mots-clés puis par IA (3 projets au plus, expériences jamais masquées) ; IA désactivée par défaut, plafond de 30 appels par jour, repli sur les mots-clés ; modèle `Gemma-4-12b` (comparé à `Qwen4`).
- Problèmes : base vidée (comptes de test, CV d'un camarade) ; popup non automatisable (activeTab) donc contrôles manuels à faire ; `.env.example` à compléter à la main (`AI_*`) ; ATS cible encore à choisir.
