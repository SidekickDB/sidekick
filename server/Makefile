MAKEFLAGS = --no-print-directory --always-make --silent
MAKE = make $(MAKEFLAGS)
DC = $(shell command -v docker-compose >/dev/null 2>&1 && echo "docker-compose" || echo "docker compose")

# Set DEV_SLOT=1, DEV_SLOT=2, etc. to run multiple instances on different ports
DEV_SLOT ?= 0

dev:
	@echo "Booting up backend w/ local db...$(if $(filter-out 0,$(DEV_SLOT)), (slot $(DEV_SLOT)),)"
	PORT=$$((8888 + $(DEV_SLOT) * 1000)) \
	SSL_PORT=$$((8889 + $(DEV_SLOT) * 1000)) \
	NREPL_PORT=$$((6005 + $(DEV_SLOT) * 1000)) \
	HZ_PORT=$$((5701 + $(DEV_SLOT) * 1000)) \
	clojure -T:build dev

memory-meter-dev:
	@echo "Booting up backend w/ local db..."
	clojure -T:build memory-meter

bootstrap-oss:
	clojure -X:dev:oss-bootstrap

dev-oss:
	@echo "Booting up backend w/ local db..."
	clojure -X:dev:oss-bootstrap
	@echo "Starting server..."
	clojure -T:build dev

install-hooks:
	@echo "Installing .git/hooks/pre-commit..."
	ln -f -s ../../server/dev-resources/hooks/pre-commit ../.git/hooks/pre-commit

docker-compose:
	$(DC) -f ./docker-compose-dev.yml build && $(DC) -f ./docker-compose-dev.yml up

dev-up:
	@echo "Migrating dev db up to latest"
	migrate -database "postgresql://localhost:5432/sidekick?sslmode=disable" -path resources/migrations up

dev-down:
	@echo "Migrating dev db up down by 1"
	migrate -database "postgresql://localhost:5432/sidekick?sslmode=disable" -path resources/migrations down 1

## Generates the blank up/down files for the migration
# Update -digits to 4 after we reach migration 999
create-migration:
	@read -p "Enter the migration name: " name; \
	migrate create -dir resources/migrations -ext sql -digits 3 -seq "$$name"

compile-java:
	clojure -T:build compile-java

test:
	TEST=true clojure -M:test

test+:
	TEST=true clojure -X:test sidekick.test-core/-main+

retest:
	TEST=true clojure -M:retest

# SidekickDB: upstream's targets for Instant's production and staging
# (deploy, restart, prod-*, staging-*, Elastic Beanstalk, Aurora) are removed
# with the scripts they ran.

psql:
	@echo "Connecting to local db..."
	psql -h localhost -d sidekick

encrypt-secret-dev:
	clj -X:encrypt-secret :env :dev

encrypt-secret-prod:
	clj -X:encrypt-secret :env :prod

encrypt-secret-staging:
	clj -X:encrypt-secret :env :staging

generate-cloudfront-key-dev:
	clj -X:generate-cloudfront-key :env :dev

generate-cloudfront-key-prod:
	clj -X:generate-cloudfront-key :env :prod

generate-cloudfront-key-staging:
	clj -X:generate-cloudfront-key :env :staging

lint:
	if command -v clj-kondo >/dev/null 2>&1; then clj-kondo --lint src test; else clojure -M:lint; fi
