MAKEFLAGS = --no-print-directory --always-make --silent
MAKE = make $(MAKEFLAGS)

github-login:
	echo "Follow instructions at https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry"

# SidekickDB: SidekickDB's image name. Releases are built and pushed by
# .github/workflows/sidekick-release-images.yml (RELEASING.md).
build-and-push-image:
	docker buildx build --platform linux/amd64,linux/arm64 --push \
		-t ghcr.io/sidekickdb/postgresql:postgresql-17-pg-hint-plan .
