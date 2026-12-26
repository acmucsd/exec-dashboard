ENV_FILE ?= .env.compose

COMPOSE_BASE = docker compose --env-file $(ENV_FILE) -f docker-compose.yml
COMPOSE_BUILD = docker compose --env-file $(ENV_FILE) -f docker-compose.yml -f docker-compose.local.yml

.DEFAULT_GOAL := help

.PHONY: help lint format dev dev-local down logs reset-db config config-build

help: ## Show available commands
	@printf "Exec Dashboard local workflow\n\n"
	@printf "Usage: make <target> [ENV_FILE=.env.compose]\n\n"
	@printf "Targets:\n"
	@awk 'BEGIN {FS = ":.*## "} /^[a-zA-Z0-9_-]+:.*## / {printf "  %-12s %s\n", $$1, $$2}' $(MAKEFILE_LIST)

install:
	npm install
	npm --prefix frontend install
	npm --prefix backend install

lint: 
	npm --prefix frontend run lint
	npm --prefix backend run lint

format: 
	npm --prefix frontend run format
	npm --prefix backend run format

dev: # spin up dependency images and run exec dev servers
	$(COMPOSE_BASE) up --wait
	npm run dev

dev-local: # same as above but with local built dependency images
	$(COMPOSE_BUILD) up --build --wait
	npm run dev

down: # spin down dependency images
	$(COMPOSE_BASE) down --remove-orphans

logs: 
	$(COMPOSE_BASE) logs -f

reset-db: ## Remove local Postgres data directory
	rm -rf ./.docker-data/postgres
	mkdir -p ./.docker-data/postgres

config: ## Validate base compose configuration
	$(COMPOSE_BASE) config

config-build: ## Validate build-mode compose configuration
	$(COMPOSE_BUILD) config
