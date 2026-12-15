# Docker Compose et volumes (R1, R2)
**Ce que c'est** : `compose.yaml` décrit les conteneurs. Un conteneur est jetable ; un *volume nommé* (`pgdata`) vit à côté et garde les données.
**Ici** : `compose.yaml:3-18` (`db`, volume monté sur `/var/lib/postgresql/data`), `:20-27` (`migrate`, attend `db` *healthy*). `docker compose rm -sf db` détruit le conteneur, pas `pgdata` : au `up`, PostgreSQL retrouve ses fichiers (R2, `scripts/check-deploy.sh`). Seul `down -v` efface les données.
**Piège** : les scripts de `docker-entrypoint-initdb.d` ne tournent que si le volume est vide.
**Secrets** : `${VAR:?}` lit `.env` (ignoré par git) et échoue s'il manque.
