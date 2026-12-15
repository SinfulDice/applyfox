# Sécurité de l'API (R6–R9, R12–R13)
- **Validation (R6)** : un schéma Zod par route (`api/src/routes/*.ts`), `.strict()` refuse les champs inconnus ; l'erreur Zod devient `400` (`api/src/app.ts`).
- **Authentification (R7)** : hook `onRequest` : lit `Authorization: Bearer …`, cherche le SHA-256 du jeton dans `sessions` (non expiré) sinon `401`. Seuls `/auth/register`, `/auth/login`, `/health` sont publics.
- **Jeton (R13)** : 32 octets aléatoires ; seule l'empreinte SHA-256 est en base (une fuite de la base ne donne pas de jeton utilisable). Valable 30 jours, supprimé à la déconnexion.
- **Mot de passe (R12)** : argon2id (lent et gourmand en mémoire exprès, résiste au brute-force). Même réponse `401` pour email inconnu et mauvais mot de passe.
- **Isolation (R8)** : chaque requête filtre sur `user_id = req.userId` (venant du jeton, jamais du corps) ; ressource d'un autre → `404`, pas `403` (on ne révèle pas qu'elle existe).
- **SQL (R9)** : Drizzle paramètre toutes les valeurs ; test qui stocke `Robert'); DROP TABLE users;--` comme simple texte et test qui interdit `sql.raw`.
